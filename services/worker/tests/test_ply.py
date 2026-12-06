"""PLY geometry is parsed, measured and repaired without a reference model."""
from pathlib import Path
import struct

import numpy as np
import pytest

from aifix_worker.geometry.pipeline import analyze_file, load_mesh, repair_file
from aifix_worker.geometry.ply import MAX_HEADER_BYTES, MAX_LINE_BYTES
from aifix_worker.geometry.repair import refine_interior
from aifix_worker.geometry.job import execute_task
import threading

FIXTURE = Path(__file__).resolve().parents[3] / "tests/fixtures/models/ply-open-box-ascii.ply"


def small_ply(vertices=None, faces=None, encoding="ascii", extra_header="", colors=False):
    vertices = vertices if vertices is not None else [
        [0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0],
    ]
    faces = faces if faces is not None else [[0, 1, 2, 3]]
    header = (
        f"ply\nformat {encoding} 1.0\n{extra_header}"
        f"element vertex {len(vertices)}\n"
        "property double x\nproperty double y\nproperty double z\n"
        + ("property uchar red\nproperty uchar green\nproperty uchar blue\n" if colors else "")
        + f"element face {len(faces)}\nproperty list uchar int vertex_indices\nend_header\n"
    ).encode()
    if encoding == "ascii":
        body = "".join(" ".join(str(value) for value in vertex)
                       + (" 255 128 0" if colors else "") + "\n" for vertex in vertices)
        body += "".join(str(len(face)) + " " + " ".join(map(str, face)) + "\n"
                        for face in faces)
        return header + body.encode()
    endian = "<" if encoding == "binary_little_endian" else ">"
    body = b"".join(struct.pack(endian + "ddd", *vertex)
                    + (b"\xff\x80\x00" if colors else b"") for vertex in vertices)
    body += b"".join(struct.pack(endian + "B" + "i" * len(face), len(face), *face)
                     for face in faces)
    return header + body


@pytest.mark.parametrize("encoding", ["ascii", "binary_little_endian", "binary_big_endian"])
def test_encodings_are_geometry_only_and_do_not_resolve_texture_comments(encoding, monkeypatch):
    def forbidden_loader(*args, **kwargs):
        raise AssertionError("PLY must not enter a resource-resolving loader")
    monkeypatch.setattr("aifix_worker.geometry.pipeline.trimesh.load_scene", forbidden_loader)
    raw = small_ply(encoding=encoding, colors=True,
                    extra_header="comment TextureFile ../../private.png\n")
    mesh, source = load_mesh(raw, ".PLY", "cm", "Z")
    assert len(mesh.vertices) == 4
    assert mesh.faces.tolist() == [[0, 1, 2], [0, 2, 3]]
    assert np.allclose(np.ptp(mesh.vertices, axis=0), [20, 0, 20])
    assert source["format"] == "ply"
    assert source["plyEncoding"] == encoding
    assert source["sourcePolygonCount"] == 1
    assert source["quadsTriangulated"] == 1
    assert source["ignoredPlyProperties"] == ["blue", "green", "red"]
    assert not source["vertexColorsPreserved"]
    assert not source["texturesPreserved"]


def test_real_ply_analysis_normalization_cpu_repair_and_export_chain(tmp_path):
    raw = FIXTURE.read_bytes()
    payload = {"assetVersionId": "ply-input", "inputFormat": "ply", "units": "mm", "upAxis": "Y"}
    output = analyze_file(raw, payload, tmp_path / "analysis")
    analysis = output.result["analysis"]
    assert analysis["source"]["sourcePolygonCount"] == 5
    assert analysis["source"]["quadsTriangulated"] == 5
    assert analysis["faceCount"] == 10
    assert analysis["boundaryEdgeCount"] == 4
    assert analysis["bounds"]["dimensions"] == [20, 3, 20]
    assert analysis["supportedStrategies"] == ["planar_patch_v1"]
    assert output.files["preview"].read_bytes().startswith(b"glTF")
    canonical, _ = load_mesh(output.files["canonical"].read_bytes(), "obj", "mm", "Y")
    assert len(canonical.faces) == 10
    result = repair_file(raw, payload | {
        "assumptionsConfirmed": True, "strategy": "planar_patch_v1",
        "parameters": {"boundaryLoopId": "B001"},
    }, tmp_path / "repair")
    quality = result.result["quality"]
    assert quality["checksPassed"] is True
    assert quality["after"]["boundaryEdgeCount"] == 0
    assert quality["observedVerticesMaxDeltaMm"] == 0
    assert quality["observedFacesPreserved"] is True
    assert quality["patchFaceCount"] > 0
    assert quality["fit"]["patchSampling"]["effectiveInteriorEdgeTargetMm"] == pytest.approx(15)
    assert quality["fit"]["patchSampling"]["boundaryEdgesPreserved"] is True
    assert quality["hasGroundTruth"] is False
    assert quality["shapeAccuracy"] == "NOT_EVALUATED"
    loaded, _ = load_mesh(result.files["preview"].read_bytes(), "glb", "mm", "Y")
    assert np.allclose(np.ptp(loaded.vertices, axis=0), [20, 3, 20], atol=1e-4)


def test_coarsely_sampled_obj_boundary_uses_observed_spacing_without_budget_failure(tmp_path):
    mesh, _ = load_mesh(FIXTURE.read_bytes(), "ply", "mm", "Y")
    raw_file = tmp_path / "coarse.obj"
    mesh.write_obj(raw_file)
    result = repair_file(raw_file.read_bytes(), {
        "assetVersionId": "coarse-obj", "inputFormat": "obj", "units": "mm", "upAxis": "Y",
        "assumptionsConfirmed": True, "strategy": "planar_patch_v1",
        "parameters": {"boundaryLoopId": "B001"},
    }, tmp_path / "repair")
    quality = result.result["quality"]
    assert quality["checksPassed"] is True
    assert quality["observedVerticesMaxDeltaMm"] == 0
    assert quality["observedFacesPreserved"] is True
    assert quality["after"]["boundaryEdgeCount"] == 0
    assert quality["fit"]["patchSampling"]["nominalInteriorEdgeTargetMm"] == 2
    assert quality["fit"]["patchSampling"]["effectiveInteriorEdgeTargetMm"] == pytest.approx(15)
    assert quality["patchFaceCount"] <= 8


@pytest.mark.parametrize("width,height", [
    (2, 2), (4, 4), (10, 10), (20, 20), (100, 100), (1000, 1000),
    (20, .01), (20, 2), (2, 20),
])
def test_boundary_feasibility_target_is_bounded_across_sampling_scales(width, height):
    vertices = np.asarray([[0, 0], [width, 0], [width, height], [0, height]], dtype=float)
    original = vertices.copy()
    output, faces = refine_interior(vertices, np.asarray([[0, 1, 2], [0, 2, 3]]), 4)
    assert np.array_equal(output[:4], original)
    assert len(faces) <= 8
    assert len(output) <= 7
    edges = {tuple(sorted(edge)) for face in faces for edge in (
        (face[0], face[1]), (face[1], face[2]), (face[2], face[0]))}
    for index in range(4):
        assert tuple(sorted((index, (index + 1) % 4))) in edges
    target = max(2, .75 * max(width, height))
    protected = {tuple(sorted((index, (index + 1) % 4))) for index in range(4)}
    for a, b in edges - protected:
        assert np.linalg.norm(output[a] - output[b]) <= target + 1e-9


@pytest.mark.parametrize("encoding", ["binary_little_endian", "binary_big_endian"])
def test_binary_mesh_uses_same_analysis_and_repair_pipeline(tmp_path, encoding):
    mesh, _ = load_mesh(FIXTURE.read_bytes(), "ply", "mm", "Y")
    raw = small_ply(vertices=mesh.vertices.tolist(), faces=mesh.faces.tolist(), encoding=encoding)
    data = {"assetVersionId": "binary-ply", "inputFormat": "ply", "units": "mm", "upAxis": "Y"}
    analysis = analyze_file(raw, data, tmp_path / "analysis").result["analysis"]
    assert analysis["faceCount"] == 10
    assert analysis["boundaryEdgeCount"] == 4
    result = repair_file(raw, data | {
        "strategy": "planar_patch_v1", "assumptionsConfirmed": True,
        "parameters": {"boundaryLoopId": "B001"},
    }, tmp_path / "repair")
    assert result.result["quality"]["checksPassed"] is True
    assert result.result["quality"]["observedVerticesMaxDeltaMm"] == 0
    assert result.result["quality"]["observedFacesPreserved"] is True


def test_ply_runs_in_real_isolated_worker_process():
    stored = {}

    class Api:
        def download_input(self, task, destination):
            destination.write_bytes(FIXTURE.read_bytes())

        def upload_artifact(self, task, role, file):
            stored[role] = file.read_bytes()
            return "ply-file-" + role

    result = execute_task(Api(), {"id": "ply-task", "type": "ANALYZE_MODEL", "payload": {
        "assetVersionId": "ply-input", "inputFormat": "ply", "units": "mm", "upAxis": "Y",
    }}, threading.Event(), 20)
    assert result["analysis"]["source"]["format"] == "ply"
    assert result["analysis"]["faceCount"] == 10
    assert stored["preview"].startswith(b"glTF")
    assert set(stored) == {"canonical", "preview", "report"}


@pytest.mark.parametrize("encoding", ["ascii", "binary_little_endian", "binary_big_endian"])
def test_ply_point_cloud_is_explicitly_refused(encoding):
    with pytest.raises(ValueError, match="POINT_CLOUD_REQUIRES_SURFACE_RECONSTRUCTION"):
        load_mesh(small_ply(faces=[], encoding=encoding), "ply", "mm", "Y")


@pytest.mark.parametrize("raw,reason", [
    (small_ply(faces=[[0, 1, 2, 3, 0]]), "TRIANGLES_OR_CONVEX_QUADS_REQUIRED"),
    (small_ply(faces=[[0, 1, 7]]), "INVALID_VERTEX_OR_INDEX"),
    (small_ply(faces=[[-1, 1, 2]]), "INVALID_VERTEX_OR_INDEX"),
    (small_ply(vertices=[[0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, .01]]),
     "QUAD_MUST_BE_SIMPLE_CONVEX_PLANAR"),
    (small_ply(vertices=[[0, 0, 0], [2, 0, 0], [.4, .4, 0], [0, 2, 0]]),
     "QUAD_MUST_BE_SIMPLE_CONVEX_PLANAR"),
    (small_ply(faces=[[0, 2, 1, 3]]), "QUAD_MUST_BE_SIMPLE_CONVEX_PLANAR"),
    (small_ply(faces=[[0, 1, 2, 0]]), "QUAD_MUST_BE_SIMPLE_CONVEX_PLANAR"),
    (small_ply(vertices=[[float("nan"), 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0]]),
     "PLY_NON_FINITE_VALUE"),
    (small_ply() + b"unexpected data", "UNEXPECTED_PLY_TRAILING_DATA"),
    (small_ply(encoding="binary_little_endian")[:-1], "TRUNCATED_PLY_DATA"),
    (small_ply(encoding="binary_big_endian") + b"\x00", "UNEXPECTED_PLY_TRAILING_DATA"),
])
def test_invalid_geometry_is_refused_instead_of_silently_omitted(raw, reason):
    with pytest.raises(ValueError, match=reason):
        load_mesh(raw, "ply", "mm", "Y")


def test_triangles_remain_unmodified_and_degenerate_faces_are_diagnosed(tmp_path):
    raw = small_ply(faces=[[0, 1, 2], [0, 0, 1]])
    mesh, source = load_mesh(raw, "ply", "mm", "Y")
    assert mesh.faces.tolist() == [[0, 1, 2], [0, 0, 1]]
    assert source["quadsTriangulated"] == 0
    analysis = analyze_file(raw, {
        "assetVersionId": "bad-input", "inputFormat": "ply", "units": "mm", "upAxis": "Y",
    }, tmp_path).result["analysis"]
    assert analysis["degenerateFaceCount"] == 1
    assert analysis["repairable"] is False


def test_declared_counts_and_triangulated_complexity_refused_before_allocation(monkeypatch):
    import aifix_worker.geometry.pipeline as pipeline
    monkeypatch.setattr(pipeline, "MAX_VERTICES", 3)
    with pytest.raises(ValueError, match="MODEL_COMPLEXITY_LIMIT"):
        load_mesh(small_ply(), "ply", "mm", "Y")
    monkeypatch.setattr(pipeline, "MAX_VERTICES", 10)
    monkeypatch.setattr(pipeline, "MAX_FACES", 1)
    with pytest.raises(ValueError, match="MODEL_COMPLEXITY_LIMIT"):
        load_mesh(small_ply(), "ply", "mm", "Y")


@pytest.mark.parametrize("change,reason", [
    (lambda raw: raw.replace(b"format ascii 1.0", b"format ascii 2.0"), "INVALID_PLY_FORMAT"),
    (lambda raw: raw.replace(b"property double y", b"property double x"),
     "DUPLICATE_PLY_PROPERTY"),
    (lambda raw: raw.replace(b"property double z\n", b""), "PLY_XYZ_COORDINATES_REQUIRED"),
    (lambda raw: raw.replace(b"property list uchar int vertex_indices",
                            b"property list float int vertex_indices"),
     "PLY_INTEGER_FACE_LIST_REQUIRED"),
    (lambda raw: raw.replace(b"property list uchar int vertex_indices",
                            b"property list uchar int texture_indices"),
     "PLY_ADDITIONAL_LIST_PROPERTY_UNSUPPORTED"),
    (lambda raw: raw.replace(b"element face 1", b"element edge 1"),
     "PLY_VERTEX_THEN_FACE_REQUIRED"),
    (lambda raw: raw.replace(b"element face 1", b"element face -1"),
     "MODEL_COMPLEXITY_LIMIT"),
    (lambda raw: raw.replace(b"end_header\n", b"comment " + b"x" * MAX_LINE_BYTES + b"\n"),
     "PLY_HEADER_COMPLEXITY_LIMIT"),
    (lambda raw: raw.replace(b"end_header\n",
                            (b"comment x\n" * (MAX_HEADER_BYTES // 10 + 1)) + b"end_header\n"),
     "PLY_HEADER_COMPLEXITY_LIMIT"),
])
def test_invalid_or_unbounded_header_is_refused(change, reason):
    with pytest.raises(ValueError, match=reason):
        load_mesh(change(small_ply()), "ply", "mm", "Y")


def test_ascii_integer_ranges_and_element_row_shape_are_strict():
    raw = small_ply(colors=True).replace(b"255 128 0", b"256 128 0", 1)
    with pytest.raises(ValueError, match="PLY_INTEGER_OUT_OF_RANGE"):
        load_mesh(raw, "ply", "mm", "Y")
    raw = small_ply().replace(b"0 0 0\n", b"0 0 0 extra\n", 1)
    with pytest.raises(ValueError, match="UNEXPECTED_PLY_ROW_DATA"):
        load_mesh(raw, "ply", "mm", "Y")

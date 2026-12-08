from pathlib import Path
import json
import struct
import threading
import numpy as np
import pytest
import trimesh
from aifix_worker.geometry.pipeline import analyze_file, load_mesh, repair_file
from aifix_worker.geometry.job import execute_task
from aifix_worker.geometry.repair import boundary_method_eligibility
from aifix_worker.geometry.mesh_core import boundary_loops

FIXTURES = Path(__file__).parent / "fixtures"


def payload(strategy=None):
    result = {"assetVersionId": "input-v1", "inputFormat": "obj", "units": "mm", "upAxis": "Z"}
    if strategy:
        result.update(strategy=strategy, assumptionsConfirmed=True, parameters={})
    return result


@pytest.mark.parametrize("name,strategy", [
    ("lid", "planar_patch_v1"), ("holder", "cylindrical_patch_v1"),
    ("paperweight", "mirror_patch_v1"),
])
def test_three_real_damaged_meshes_are_computed_without_reference_truth(tmp_path, name, strategy):
    raw = (FIXTURES / f"{name}.obj").read_bytes()
    analysis = analyze_file(raw, payload(), tmp_path / "analysis")
    assert analysis.result["analysis"]["boundaryEdgeCount"] > 0
    assert analysis.result["analysis"]["boundaryLoops"][0]["id"] == "B001"
    repair_payload = payload(strategy)
    if strategy == "mirror_patch_v1":
        repair_payload["parameters"]["symmetryPlane"] = {
            "normal": [1, 0, 0], "offsetMm": 0, "source": "user_confirmed"}
    result = repair_file(raw, repair_payload, tmp_path / "repair")
    quality = result.result["quality"]
    assert quality["observedVerticesMaxDeltaMm"] == 0
    assert quality["observedFacesPreserved"] is True
    assert quality["patchFaceCount"] > 0
    assert quality["after"]["boundaryEdgeCount"] == 0
    assert quality["after"]["watertight"]
    assert quality["shapeAccuracy"] == "NOT_EVALUATED"
    assert quality["hasGroundTruth"] is False
    assert quality["usesGPU"] is False
    assert result.files["candidate"].read_bytes() != raw
    restored, _ = load_mesh(result.files["preview"].read_bytes(), "glb", "mm", "Z")
    candidate, _ = load_mesh(result.files["candidate"].read_bytes(), "obj", "mm", "Y")
    assert np.allclose(np.ptp(restored.vertices, axis=0),
                       np.ptp(candidate.vertices, axis=0), atol=.01)


def test_format_normalization_stl_welding_and_standard_glb_units(tmp_path):
    model = trimesh.creation.box(extents=[10, 20, 30])
    stl = model.export(file_type="stl")
    mesh, metadata = load_mesh(stl, "stl", "cm", "Z")
    assert len(mesh.vertices) == 8
    assert metadata["exactDuplicateVerticesMerged"] > 0
    assert np.allclose(np.ptp(mesh.vertices, axis=0), [100, 300, 200])
    glb = trimesh.Scene(trimesh.creation.box(extents=[.01, .02, .03])).export(file_type="glb")
    mesh, metadata = load_mesh(glb, "glb", "cm", "Z")
    assert np.allclose(np.ptp(mesh.vertices, axis=0), [10, 20, 30], atol=1e-5)
    assert metadata["units"] == "m"
    assert metadata["upAxis"] == "Y"


def test_multiple_boundaries_need_selection_and_preserve_other_opening(tmp_path):
    box = trimesh.creation.box()
    normals = box.face_normals
    # Remove opposing faces, representing two functionally distinct openings.
    box.update_faces(np.abs(normals[:, 2]) < .9)
    raw = box.export(file_type="obj").encode()
    data = payload("planar_patch_v1") | {"upAxis": "Y"}
    analysis = analyze_file(raw, data, tmp_path / "analysis").result["analysis"]
    assert len(analysis["boundaryLoops"]) == 2
    with pytest.raises(ValueError, match="BOUNDARY_SELECTION_REQUIRED"):
        repair_file(raw, data, tmp_path / "refused")
    data["parameters"] = {"boundaryLoopId": "B001"}
    result = repair_file(raw, data, tmp_path / "selected")
    assert result.result["quality"]["after"]["boundaryEdgeCount"] == 4
    assert not result.result["quality"]["after"]["watertight"]


def test_frozen_context_prevents_closing_opening_and_preserves_measured_geometry(tmp_path):
    box = trimesh.creation.box()
    box.update_faces(np.abs(box.face_normals[:, 2]) < .9)
    raw = box.export(file_type="obj").encode()
    data = payload("planar_patch_v1") | {
        "upAxis": "Y", "parameters": {"boundaryLoopId": "B001"}, "contextRevision": 3,
        "selectionContext": {
            "assetVersionId": "input-v1", "revision": 3,
            "selections": [{"boundaryLoopId": "B001", "role": "REPAIR", "note": "补缺口"},
                           {"boundaryLoopId": "B002", "role": "OPENING", "note": "保留功能开口"}],
            "preserveObservedGeometry": True, "protectionNote": "保护全部已观测几何",
            "source": "USER_PROVIDED",
        },
        # User dimensions have no authority to scale or rewrite observed vertices.
        "references": [{"kind": "DIMENSION", "source": "USER_PROVIDED",
                        "dimensions": [{"label": "外径", "value": 123, "unit": "cm"}]}],
    }
    result = repair_file(raw, data, tmp_path / "repair")
    assert result.result["quality"]["after"]["boundaryEdgeCount"] == 4
    assert result.result["quality"]["observedVerticesMaxDeltaMm"] == 0
    assert result.result["quality"]["observedFacesPreserved"] is True
    for changed, reason in (
        ({"parameters": {"boundaryLoopId": "B002"}}, "TARGET_NOT_SAVED_REPAIR_BOUNDARY"),
        ({"contextRevision": 2}, "REPAIR_CONTEXT_REVISION_MISMATCH"),
        ({"selectionContext": data["selectionContext"] | {"assetVersionId": "wrong"}},
         "REPAIR_SELECTION_VERSION_MISMATCH"),
    ):
        with pytest.raises(ValueError, match=reason):
            repair_file(raw, data | changed, tmp_path / "refused")


def test_invalid_or_unapproved_inputs_and_symmetry_are_refused(tmp_path):
    with pytest.raises(ValueError):
        load_mesh(b"", "obj", "mm", "Y")
    with pytest.raises(ValueError):
        load_mesh(b"v nan 0 0\nv 0 1 0\nv 0 0 1\nf 1 2 3", "obj", "mm", "Y")
    raw = (FIXTURES / "paperweight.obj").read_bytes()
    with pytest.raises(ValueError, match="APPROVED_PLAN_REQUIRED"):
        repair_file(raw, payload(), tmp_path / "unapproved")
    with pytest.raises(ValueError, match="CONFIRMED_SYMMETRY_PLANE_REQUIRED"):
        repair_file(raw, payload("mirror_patch_v1"), tmp_path / "unconfirmed")
    with pytest.raises(ValueError):
        repair_file(raw, payload("cylindrical_patch_v1"), tmp_path / "wrong_prior")


def test_glb_external_resources_and_huge_accessor_are_refused():
    for document in (
        {"asset": {"version": "2.0"}, "buffers": [{"uri": "https://example.test/private"}]},
        {"asset": {"version": "2.0"}, "accessors": [{"count": 2**40}]},
    ):
        js = json.dumps(document).encode()
        js += b" " * (-len(js) % 4)
        raw = struct.pack("<IIIII", 0x46546C67, 2, 20 + len(js), len(js), 0x4E4F534A) + js
        with pytest.raises(ValueError):
            load_mesh(raw, "glb", "m", "Y")


def test_actual_isolated_geometry_process_downloads_and_uploads_artifacts(tmp_path):
    stored = {}

    class Api:
        def download_input(self, task, destination):
            destination.write_bytes((FIXTURES / "lid.obj").read_bytes())

        def upload_artifact(self, task, role, file):
            stored[role] = file.read_bytes()
            return "file-" + role

    result = execute_task(Api(), {"id": "t1", "type": "ANALYZE_MODEL", "payload": payload()},
                          threading.Event(), 20)
    assert set(result["artifacts"]) == {"canonical", "preview", "report"}
    assert result["analysis"]["kind"] == "MESH_ANALYSIS"
    assert stored["preview"][:4] == b"glTF"
    assert json.loads(stored["report"])["hasGroundTruth"] is False


def test_isolated_repair_accepts_bounded_large_chinese_reference_snapshot(tmp_path):
    class Api:
        def download_input(self, task, destination):
            destination.write_bytes((FIXTURES / "lid.obj").read_bytes())

        def upload_artifact(self, task, role, file):
            return "file-" + role

    data = payload("planar_patch_v1") | {
        "contextRevision": 1,
        "selectionContext": {
            "assetVersionId": "input-v1", "revision": 1, "source": "USER_PROVIDED",
            "preserveObservedGeometry": True, "protectionNote": "保护已观测几何",
            "selections": [{"boundaryLoopId": "B001", "role": "REPAIR", "note": ""}],
        },
        "references": [{
            "id": f"ref-{i}", "assetVersionId": "input-v1", "kind": "NOTE", "title": "说明",
            "description": "参考" * 1000, "source": "USER_PROVIDED", "dimensions": [],
            "visualAnalysisPerformed": False, "createdAt": "2026-12-06T01:00:00Z",
            "createdBy": "operator",
        } for i in range(12)],
    }
    assert len(json.dumps(data, ensure_ascii=False).encode()) > 65536
    result = execute_task(Api(), {"id": "t2", "type": "REPAIR_MODEL", "payload": data},
                          threading.Event(), 20)
    assert result["kind"] == "MESH_REPAIR"
    assert result["quality"]["observedVerticesMaxDeltaMm"] == 0
    assert result["quality"]["checksPassed"] is True


def test_complexity_is_refused_before_trimesh_allocates(monkeypatch):
    import aifix_worker.geometry.pipeline as pipeline
    monkeypatch.setattr(pipeline, "MAX_FACES", 2)
    monkeypatch.setattr(pipeline, "MAX_GLB_FACES", 2)
    monkeypatch.setattr(pipeline, "MAX_BINARY_STL_FACES", 2)

    def must_not_parse(*args, **kwargs):
        raise AssertionError("Parser must not be reached for declared oversize geometry")

    monkeypatch.setattr(pipeline.trimesh, "load_scene", must_not_parse)
    obj = b"v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\nf 1 2 3\nf 1 2 3\n"
    binary_stl = b"\0" * 80 + struct.pack("<I", 3)
    ascii_stl = b"solid a\n" + b"facet normal 0 0 1\n" * 3 + b"endsolid\n"
    document = {
        "asset": {"version": "2.0"}, "accessors": [{"count": 3}],
        "meshes": [{"primitives": [{"indices": 0}]}],
        "nodes": [{"mesh": 0}, {"mesh": 0}, {"mesh": 0}],
    }
    js = json.dumps(document).encode()
    js += b" " * (-len(js) % 4)
    glb = struct.pack("<IIIII", 0x46546C67, 2, 20 + len(js), len(js), 0x4E4F534A) + js
    for raw, fmt in ((obj, "obj"), (binary_stl, "stl"), (ascii_stl, "stl"), (glb, "glb")):
        with pytest.raises(ValueError, match="COMPLEXITY_LIMIT"):
            load_mesh(raw, fmt, "mm", "Y")


def test_holder_analysis_contains_measured_cylinder_prior_without_repair(tmp_path, monkeypatch):
    import aifix_worker.geometry.repair as adapter
    raw = (FIXTURES / "holder.obj").read_bytes()
    mesh, _ = load_mesh(raw, "obj", "mm", "Z")
    original_vertices, original_faces = mesh.vertices.copy(), mesh.faces.copy()
    # Analysis must not enter triangulation, subdivision or candidate construction.
    def not_repair(*args, **kwargs):
        raise AssertionError("Analysis may fit a prior, but must not generate a patch")
    monkeypatch.setattr(adapter, "triangulate_simple_polygon", not_repair)
    monkeypatch.setattr(adapter, "refine_interior", not_repair)
    eligibility = boundary_method_eligibility(mesh, boundary_loops(mesh)[0])
    cylinder = eligibility["cylindrical_patch_v1"]
    assert cylinder["eligible"] is True
    assert cylinder["fit"]["radiusMm"] == pytest.approx(28, abs=.001)
    assert cylinder["fit"]["maxRadialResidualMm"] < .001
    assert 0 < cylinder["fit"]["arcDegrees"] < 180
    assert np.allclose(np.abs(cylinder["fit"]["axis"]), [0, 1, 0], atol=1e-6)
    assert eligibility["planar_patch_v1"]["eligible"] is False
    assert eligibility["planar_patch_v1"]["fit"]["boundaryPlaneMaxResidualMm"] > .02
    assert eligibility["mirror_patch_v1"]["requiresUserPrior"] is True
    assert eligibility["mirror_patch_v1"]["eligible"] is False
    assert np.array_equal(mesh.vertices, original_vertices)
    assert np.array_equal(mesh.faces, original_faces)
    analysis = analyze_file(raw, payload(), tmp_path).result["analysis"]
    assert analysis["supportedStrategies"] == ["cylindrical_patch_v1", "freeform_patch_v1"]
    assert analysis["conditionalStrategies"] == ["mirror_patch_v1", "local_symmetry_patch_v1"]


def test_flat_neighbours_do_not_supply_a_cylinder_axis_prior(tmp_path):
    analysis = analyze_file((FIXTURES / "lid.obj").read_bytes(), payload(), tmp_path).result["analysis"]
    methods = analysis["boundaryLoops"][0]["methodEligibility"]
    assert methods["planar_patch_v1"]["eligible"] is True
    assert methods["cylindrical_patch_v1"]["eligible"] is False
    assert methods["cylindrical_patch_v1"]["reasonCode"] == (
        "CYLINDER_NEIGHBOUR_NORMAL_SPREAD_INSUFFICIENT")
    assert analysis["supportedStrategies"] == ["freeform_patch_v1", "planar_patch_v1"]

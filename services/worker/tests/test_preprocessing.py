import io
from pathlib import Path

import numpy as np
from PIL import Image
import pytest
import trimesh

from aifix_worker.geometry.appearance import Appearance
from aifix_worker.geometry.mesh_core import Mesh, topology
from aifix_worker.geometry.pipeline import analyze_file, load_mesh
from aifix_worker.geometry.preprocessing import preprocess

FIXTURES = Path(__file__).parent / "fixtures"


def sphere(subdivisions=2):
    shape = trimesh.creation.icosphere(subdivisions=subdivisions, radius=30)
    return Mesh(np.asarray(shape.vertices).copy(), np.asarray(shape.faces).copy())


def texture(mesh, seams=False):
    output = io.BytesIO()
    Image.new("RGB", (8, 8), (70, 120, 80)).save(output, format="PNG")
    uv = mesh.vertices[mesh.faces][:, :, [0, 2]] / 100 + .5
    if seams:
        uv += np.arange(len(mesh.faces))[:, None, None] * .1
    mesh.appearance = Appearance(uv, output.getvalue(), "image/png",
                                 {"baseColorFactor": [1, 1, 1, 1], "roughnessFactor": .7,
                                  "metallicFactor": 0}, {})
    return mesh


def test_default_analysis_does_not_preprocess_or_change_mesh(tmp_path):
    raw = (FIXTURES / "lid.obj").read_bytes()
    original, _ = load_mesh(raw, "obj", "mm", "Z")
    result = analyze_file(raw, {"assetVersionId": "source", "inputFormat": "obj",
                               "units": "mm", "upAxis": "Z"}, tmp_path)
    canonical, _ = load_mesh(result.files["canonical"].read_bytes(), "obj", "mm", "Y")
    assert "preprocessing" not in result.result["analysis"]
    assert np.allclose(canonical.vertices, original.vertices, atol=1e-10)
    assert np.array_equal(canonical.faces, original.faces)
    unchanged, report = preprocess(original, {})
    assert not report["applied"] and not report["geometryChanged"]
    assert np.array_equal(unchanged.vertices, original.vertices)
    assert np.array_equal(unchanged.faces, original.faces)
    assert report["maxRetainedVertexDisplacementMm"] == 0


@pytest.mark.parametrize("parameters", [
    {"keepLargestComponent": 1}, {"repairWinding": "true"}, {"smoothingIterations": True},
    {"smoothingIterations": 6}, {"smoothingLambda": .51}, {"smoothingLambda": float("nan")},
    {"targetFaces": 3}, {"targetFaces": True}, {"targetFaces": 500001},
    {"unboundedScript": "anything"}, [],
])
def test_preprocessing_strictly_bounds_and_types_parameters(parameters):
    with pytest.raises(ValueError, match="INVALID_PREPROCESSING_PARAMETERS"):
        preprocess(sphere(1), parameters)


def test_largest_component_is_explicit_and_keeps_material_and_uv_association():
    large, small = sphere(1), sphere(0)
    vertices = np.vstack((large.vertices, small.vertices + [200, 0, 0]))
    faces = np.vstack((large.faces, small.faces + len(large.vertices)))
    source = texture(Mesh(vertices, faces), seams=True)
    before_vertices, before_faces = source.vertices.copy(), source.faces.copy()
    result, report = preprocess(source, {"keepLargestComponent": True})
    assert len(result.faces) == len(large.faces)
    assert report["removedFaceCount"] == len(small.faces)
    assert report["before"]["topology"]["components"] == 2
    assert report["after"]["topology"]["components"] == 1
    assert np.array_equal(result.appearance.face_uv, source.appearance.face_uv[:len(large.faces)])
    assert report["maxRetainedVertexDisplacementMm"] == 0
    assert report["sourceFileModified"] is False
    assert not report["noiseRemovalVerified"]
    assert np.array_equal(source.vertices, before_vertices) and np.array_equal(source.faces, before_faces)


def test_winding_repair_reorders_uv_with_the_same_geometric_corners():
    source = texture(sphere(1), seams=True)
    source.faces[7] = source.faces[7, [0, 2, 1]]
    source.appearance.face_uv[7] = source.appearance.face_uv[7, [0, 2, 1]]
    original_faces, original_uv = source.faces.copy(), source.appearance.face_uv.copy()
    result, report = preprocess(source, {"repairWinding": True})
    assert topology(result)["consistent_winding"]
    assert report["operations"][0]["flippedFaceCount"] == 1
    assert np.array_equal(result.faces[7], original_faces[7, [0, 2, 1]])
    assert np.array_equal(result.appearance.face_uv[7], original_uv[7, [0, 2, 1]])
    assert report["maxRetainedVertexDisplacementMm"] == 0
    assert np.array_equal(source.faces, original_faces)


def test_smoothing_measures_actual_vertex_motion_without_changing_uv_or_topology():
    source = texture(sphere(2))
    before = source.vertices.copy()
    result, report = preprocess(source, {"smoothingIterations": 2, "smoothingLambda": .25})
    distance = np.linalg.norm(result.vertices - before, axis=1)
    assert report["maxRetainedVertexDisplacementMm"] == pytest.approx(distance.max())
    assert report["rmsRetainedVertexDisplacementMm"] == pytest.approx(np.sqrt(np.mean(distance**2)))
    assert report["maxRetainedVertexDisplacementMm"] > 0
    assert topology(result)["watertight"] and topology(result)["consistent_winding"]
    assert np.array_equal(result.appearance.face_uv, source.appearance.face_uv)
    assert np.array_equal(result.faces, source.faces)
    assert np.array_equal(source.vertices, before)
    assert not report["scanAccuracyEvaluated"]


def test_open_boundary_vertices_are_pinned_during_smoothing():
    mesh, _ = load_mesh((FIXTURES / "lid.obj").read_bytes(), "obj", "mm", "Z")
    from aifix_worker.geometry.mesh_core import boundary_loops
    boundary = np.unique(np.concatenate(boundary_loops(mesh)))
    result, report = preprocess(mesh, {"smoothingIterations": 1, "smoothingLambda": .2})
    assert np.array_equal(result.vertices[boundary], mesh.vertices[boundary])
    assert report["before"]["topology"]["boundary_edges"] == report["after"]["topology"]["boundary_edges"]


def test_controlled_simplification_reduces_faces_and_retains_a_closed_surface():
    source = sphere(3)
    original = source.vertices.copy()
    result, report = preprocess(source, {"targetFaces": 700})
    operation = report["operations"][0]
    assert len(result.faces) < len(source.faces)
    assert operation["targetReached"] == (len(result.faces) <= 700)
    assert report["removedFaceCount"] == len(source.faces) - len(result.faces)
    stats = topology(result)
    assert stats["watertight"] and stats["consistent_winding"]
    assert stats["degenerate_faces"] == 0 and stats["nonmanifold_edges"] == 0
    assert report["maxRetainedVertexDisplacementMm"] > 0
    assert np.array_equal(source.vertices, original)


def test_uv_seams_prevent_unsafe_collapse_and_unreached_target_is_reported():
    source = texture(sphere(1), seams=True)
    result, report = preprocess(source, {"targetFaces": 4})
    assert not report["operations"][0]["targetReached"]
    assert report["operations"][0]["protectedVertexCount"] == len(source.vertices)
    assert np.array_equal(result.faces, source.faces)
    assert np.array_equal(result.vertices, source.vertices)
    assert np.array_equal(result.appearance.face_uv, source.appearance.face_uv)


def test_material_face_uv_survives_preprocessed_glb_publication(tmp_path):
    source = texture(sphere(1))
    source.faces[7] = source.faces[7, [0, 2, 1]]
    source.appearance.face_uv[7] = source.appearance.face_uv[7, [0, 2, 1]]
    path = tmp_path / "source.glb"
    source.write_glb(path)
    raw = path.read_bytes()
    result = analyze_file(raw, {"assetVersionId": "derived", "inputFormat": "glb", "units": "m",
                               "upAxis": "Y", "preprocessing": {"repairWinding": True}},
                          tmp_path / "analysis")
    analysis = result.result["analysis"]
    assert analysis["preprocessing"]["operations"][0]["flippedFaceCount"] == 1
    assert analysis["consistentWinding"]
    canonical, _ = load_mesh(result.files["canonical"].read_bytes(), "glb", "m", "Y")
    assert canonical.appearance.image == source.appearance.image
    assert np.all(canonical.appearance.material_ids == 0)
    assert topology(canonical)["consistent_winding"]
    assert path.read_bytes() == raw


def test_feature_preserving_fairing_is_cumulatively_bounded_and_source_immutable():
    source = sphere(2)
    source.vertices[50] += [.1, -.08, .06]
    original = source.vertices.copy()
    result, report = preprocess(source, {"denoiseIterations": 5, "maxDisplacementMm": .03})
    assert np.linalg.norm(result.vertices-original, axis=1).max() <= .030000001
    assert np.linalg.norm(result.vertices-original, axis=1).max() > 0
    assert report["operations"][0]["boundaryMaterialUvAndSharpVerticesPinned"]
    assert np.array_equal(source.vertices, original)
    pinned = texture(sphere(1), seams=True)
    unchanged, _ = preprocess(pinned, {"denoiseIterations": 3})
    assert np.array_equal(unchanged.vertices, pinned.vertices)


def test_explicit_axis_rotation_records_matrix_without_scale_or_inference():
    source = sphere(1)
    output, report = preprocess(source, {"rotationDegrees": [90, 0, 0]})
    np.testing.assert_allclose(np.linalg.norm(output.vertices, axis=1),
                               np.linalg.norm(source.vertices, axis=1))
    np.testing.assert_allclose(output.vertices[:, 1], -source.vertices[:, 2], atol=1e-12)
    assert report["operations"][0]["order"] == "X_THEN_Y_THEN_Z"
    assert not report["operations"][0]["automaticOrientationInferred"]
    for params in ({"denoiseIterations": True}, {"maxDisplacementMm": 3},
                   {"featureAngleDegrees": 0}, {"rotationDegrees": [0, float("inf"), 0]}):
        with pytest.raises(ValueError):
            preprocess(source, params)


def test_synthetic_plane_noise_is_reduced_without_moving_open_edges():
    x, y = np.meshgrid(np.arange(21, dtype=float), np.arange(21, dtype=float))
    z = np.random.default_rng(281).normal(0, .03, x.size)
    source = Mesh(np.column_stack((x.ravel(), y.ravel(), z)), np.asarray([
        triangle for row in range(20) for col in range(20)
        for a in [row*21+col] for triangle in [[a, a+1, a+22], [a, a+22, a+21]]
    ]))
    border = (x.ravel() == 0) | (x.ravel() == 20) | (y.ravel() == 0) | (y.ravel() == 20)
    result, report = preprocess(source, {"denoiseIterations": 3, "maxDisplacementMm": .08})
    # Ground truth is used only here, after preparation, to assess a controlled plane.
    before = np.sqrt(np.mean(source.vertices[~border, 2]**2))
    after = np.sqrt(np.mean(result.vertices[~border, 2]**2))
    assert after < before*.8
    assert np.array_equal(result.vertices[border], source.vertices[border])
    assert np.linalg.norm(result.vertices-source.vertices, axis=1).max() <= .080000001
    assert not report["noiseRemovalVerified"]  # A production report has no ground truth.

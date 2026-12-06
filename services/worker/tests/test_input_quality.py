from pathlib import Path

import numpy as np
import pytest
import trimesh

from aifix_worker.geometry.mesh_core import Mesh, topology
from aifix_worker.geometry.pipeline import analyze, load_mesh, repair_file
from aifix_worker.geometry.quality import boundary_sampling, mesh_input_quality


FIXTURE = Path(__file__).resolve().parents[3] / "tests/fixtures/models/ply-open-box-ascii.ply"


def open_box():
    return load_mesh(FIXTURE.read_bytes(), "ply", "mm", "Y")[0]


def as_obj(mesh, path):
    mesh.write_obj(path)
    return path.read_bytes()


def repair_payload(strategy="planar_patch_v1"):
    return {"assetVersionId": "quality-input", "inputFormat": "obj", "units": "mm", "upAxis": "Y",
            "assumptionsConfirmed": True, "strategy": strategy,
            "parameters": {"boundaryLoopId": "B001"}}


def test_duplicate_triangle_counts_distinguish_cyclic_and_opposed_faces():
    vertices = np.asarray([[0, 0, 0], [1, 0, 0], [0, 1, 0]], dtype=float)
    forward = np.asarray([[0, 1, 2], [1, 2, 0], [2, 0, 1]])
    quality = mesh_input_quality(Mesh(vertices, forward))
    assert quality["duplicateFaceCount"] == 2
    assert quality["sameWindingDuplicateFaceCount"] == 2
    assert quality["opposedWindingDuplicateFaceGroupCount"] == 0
    both = np.vstack((forward, forward[:, ::-1]))
    quality = mesh_input_quality(Mesh(vertices, both))
    assert quality["duplicateFaceCount"] == 5
    assert quality["sameWindingDuplicateFaceCount"] == 4
    assert quality["opposedWindingDuplicateFaceGroupCount"] == 1
    # Degenerate repeated-index cyclic forms remain one oriented class too.
    degenerate = np.asarray([[0, 0, 1], [0, 1, 0], [1, 0, 0]])
    quality = mesh_input_quality(Mesh(vertices, degenerate))
    assert quality["duplicateFaceCount"] == 2
    assert quality["sameWindingDuplicateFaceCount"] == 2
    assert quality["opposedWindingDuplicateFaceGroupCount"] == 0


def test_sampling_distribution_measures_actual_unique_edges_and_area():
    mesh = Mesh(np.asarray([[0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0]], dtype=float),
                np.asarray([[0, 1, 2], [0, 2, 3]]))
    quality = mesh_input_quality(mesh)
    assert quality["uniqueEdgeCount"] == 5
    assert quality["edgeLengthMm"]["min"] == 2
    assert quality["edgeLengthMm"]["max"] == pytest.approx(2 * np.sqrt(2))
    assert quality["edgeLengthMm"]["median"] == 2
    assert quality["triangleAreaMm2"] == {
        "min": 2, "p05": 2, "median": 2, "p95": 2, "max": 2, "mean": 2,
    }
    assert quality["scanNoiseEvaluated"] is False
    assert quality["scanAccuracyEvaluated"] is False
    boundary = boundary_sampling(mesh.vertices)
    assert boundary["edgeCount"] == 4
    assert boundary["edgeLengthMm"] == {
        "min": 2, "p05": 2, "median": 2, "p95": 2, "max": 2, "mean": 2,
    }


def test_opposed_duplicate_gate_detects_bad_sheet_that_legacy_topology_can_miss(tmp_path):
    box = open_box()
    offset = len(box.vertices)
    # A zero-thickness opposite-face pair has edge-count=2 and consistent
    # winding, yet is not an independent closed solid suitable for repair.
    vertices = np.vstack((box.vertices, [[30, 0, 0], [31, 0, 0], [30, 1, 0]]))
    faces = np.vstack((box.faces, [[offset, offset + 1, offset + 2],
                                  [offset, offset + 2, offset + 1]]))
    mesh = Mesh(vertices, faces)
    old = topology(mesh)
    assert old["nonmanifold_edges"] == 0
    assert old["degenerate_faces"] == 0
    assert old["consistent_winding"] is True
    analysis = analyze(mesh, "quality-input")
    assert analysis["inputQuality"]["opposedWindingDuplicateFaceGroupCount"] == 1
    assert analysis["automaticRepairBlockers"] == ["DUPLICATE_TRIANGLES_REQUIRE_MANUAL_REVIEW"]
    assert analysis["repairable"] is False
    assert analysis["supportedStrategies"] == []
    assert analysis["conditionalStrategies"] == []
    diagnostic = next(item for item in analysis["diagnostics"]
                      if item["code"] == "DUPLICATE_TRIANGLES_REQUIRE_MANUAL_REVIEW")
    assert diagnostic["severity"] == "ERROR"
    assert diagnostic["blocksAutomaticRepair"] is True
    assert diagnostic["count"] == 1
    for boundary in analysis["boundaryLoops"]:
        assert boundary["sampling"]["edgeLengthMm"]["max"] == 20
        for eligibility in boundary["methodEligibility"].values():
            assert eligibility["eligible"] is False
            assert eligibility["reasonCode"] == "INPUT_TOPOLOGY_BLOCKED"
    raw = as_obj(mesh, tmp_path / "opposed.obj")
    for strategy in ("planar_patch_v1", "cylindrical_patch_v1", "mirror_patch_v1"):
        with pytest.raises(ValueError, match="MESH_NOT_SUITABLE_FOR_AUTOMATIC_REPAIR"):
            repair_file(raw, repair_payload(strategy), tmp_path / strategy)


def test_unused_vertex_is_reported_and_preserved_without_blanket_repair_refusal(tmp_path):
    box = open_box()
    mesh = Mesh(np.vstack((box.vertices, [[0, 1, 0]])), box.faces.copy())
    analysis = analyze(mesh, "quality-input")
    assert analysis["inputQuality"]["unusedVertexCount"] == 1
    assert analysis["inputQuality"]["referencedVertexCount"] == 8
    assert analysis["repairable"] is True
    assert analysis["automaticRepairBlockers"] == []
    diagnostic = next(item for item in analysis["diagnostics"]
                      if item["code"] == "UNREFERENCED_VERTICES_PRESERVED")
    assert diagnostic["blocksAutomaticRepair"] is False
    assert diagnostic["severity"] == "WARNING"
    result = repair_file(as_obj(mesh, tmp_path / "unused.obj"),
                         repair_payload(), tmp_path / "repair")
    quality = result.result["quality"]
    assert quality["checksPassed"] is True
    assert quality["observedVerticesMaxDeltaMm"] == 0
    assert quality["observedFacesPreserved"] is True
    assert quality["inputQuality"]["unusedVertexCount"] == 1
    assert quality["outputQuality"]["unusedVertexCount"] == 1
    candidate, _ = load_mesh(result.files["candidate"].read_bytes(), "obj", "mm", "Y")
    assert np.array_equal(candidate.vertices[:len(mesh.vertices)], mesh.vertices)


def test_normal_multiple_components_are_descriptive_not_an_automatic_blocker(tmp_path):
    box = open_box()
    closed = trimesh.creation.box(extents=[4, 4, 4])
    closed.apply_translation([30, 0, 0])
    mesh = Mesh(np.vstack((box.vertices, closed.vertices)),
                np.vstack((box.faces, closed.faces + len(box.vertices))))
    analysis = analyze(mesh, "quality-input")
    assert analysis["connectedComponents"] == 2
    assert analysis["repairable"] is True
    assert analysis["automaticRepairBlockers"] == []
    assert analysis["supportedStrategies"] == ["planar_patch_v1"]
    diagnostic = next(item for item in analysis["diagnostics"]
                      if item["code"] == "MULTIPLE_CONNECTED_COMPONENTS")
    assert diagnostic["severity"] == "INFO"
    assert diagnostic["count"] == 2
    assert diagnostic["blocksAutomaticRepair"] is False
    quality = repair_file(as_obj(mesh, tmp_path / "multi.obj"),
                          repair_payload(), tmp_path / "repair").result["quality"]
    assert quality["checksPassed"] is True
    assert quality["observedFacesPreserved"] is True
    assert quality["observedVerticesMaxDeltaMm"] == 0
    assert quality["after"]["connectedComponents"] == 2


def test_candidate_guard_independently_refuses_opposed_faces_even_when_basic_topology_passes(
        tmp_path, monkeypatch):
    import aifix_worker.geometry.pipeline as pipeline
    from aifix_worker.geometry.repair import patch_surface
    box = open_box()
    candidate, fit = patch_surface(box, "planar", "B001")
    offset = len(candidate.vertices)
    bad = Mesh(np.vstack((candidate.vertices, [[30, 0, 0], [31, 0, 0], [30, 1, 0]])),
               np.vstack((candidate.faces, [[offset, offset + 1, offset + 2],
                                            [offset, offset + 2, offset + 1]])))
    assert topology(bad)["consistent_winding"] is True
    assert topology(bad)["nonmanifold_edges"] == 0
    assert topology(bad)["boundary_edges"] == 0
    monkeypatch.setattr(pipeline, "patch_surface", lambda *args, **kwargs: (bad, fit))
    with pytest.raises(ValueError, match="CANDIDATE_FAILED_INDEPENDENT_TOPOLOGY_CHECK"):
        repair_file(as_obj(box, tmp_path / "input.obj"), repair_payload(), tmp_path / "blocked")
    assert not (tmp_path / "blocked").exists()


@pytest.mark.parametrize("name", ["lid", "holder", "paperweight"])
def test_verified_damaged_meshes_gain_sampling_without_false_topology_gates(name):
    raw = (Path(__file__).parent / "fixtures" / f"{name}.obj").read_bytes()
    mesh, _ = load_mesh(raw, "obj", "mm", "Z")
    before_vertices, before_faces = mesh.vertices.copy(), mesh.faces.copy()
    analysis = analyze(mesh, "quality-input")
    assert analysis["automaticRepairBlockers"] == []
    assert analysis["inputQuality"]["duplicateFaceCount"] == 0
    assert analysis["inputQuality"]["edgeLengthMm"]["p95"] > 0
    assert analysis["inputQuality"]["triangleAreaMm2"]["p05"] > 0
    for boundary in analysis["boundaryLoops"]:
        assert boundary["sampling"]["edgeCount"] == boundary["edgeCount"]
        assert boundary["sampling"]["edgeLengthMm"]["max"] > 0
    assert np.array_equal(mesh.vertices, before_vertices)
    assert np.array_equal(mesh.faces, before_faces)

import numpy as np
import pytest
import trimesh

pytest.importorskip("scipy")

from aifix_worker.geometry.local_symmetry import repair_local_symmetry, weld_copied_cut
from aifix_worker.geometry.mesh_core import topology
from aifix_worker.geometry.pipeline import analyze_file, load_mesh, repair_file


def damaged():
    original = trimesh.creation.icosphere(subdivisions=3, radius=20)
    # A genuinely three-dimensional rounded part is removed, not a planar hole.
    vertices, faces, _ = trimesh.intersections.slice_faces_plane(
        np.asarray(original.vertices), np.asarray(original.faces),
        plane_normal=[-1, 0, 0], plane_origin=[10, 0, 0])
    return weld_copied_cut(vertices, faces)


def test_local_counterpart_transfer_closes_a_missing_volume_and_keeps_observations(tmp_path):
    source = damaged()
    result, fit = repair_local_symmetry(
        source, "B001", {"normal": [1, 0, 0], "offsetMm": 0, "source": "user_confirmed"})
    assert np.array_equal(result.vertices[:len(source.vertices)], source.vertices)
    assert np.array_equal(result.faces[:len(source.faces)], source.faces)
    assert result.vertices[:, 0].max() > 19
    assert topology(result)["watertight"]
    assert not fit["usesGroundTruth"] and not fit["registeredProductionStrategy"]
    assert fit["donorFaceCount"] > 100 and fit["bridgeFaceCount"] > 10
    output = tmp_path/"candidate.glb"
    result.write_glb(output, len(source.faces))
    roundtrip, _ = load_mesh(output.read_bytes(), "glb", "m", "Y")
    assert topology(roundtrip)["watertight"]
    assert topology(roundtrip)["consistent_winding"]


@pytest.mark.parametrize("plane", [
    None, {"normal": [1, 0, 0], "offsetMm": 0},
    {"normal": [2, 0, 0], "offsetMm": 0, "source": "user_confirmed"},
    {"normal": [0, 1, 0], "offsetMm": 0, "source": "user_confirmed"},
])
def test_part_transfer_requires_explicit_geometrically_compatible_prior(plane):
    with pytest.raises(ValueError):
        repair_local_symmetry(damaged(), "B001", plane)


def research_request():
    return {"assetVersionId": "research-v", "inputFormat": "glb", "units": "m", "upAxis": "Y",
            "strategy": "local_symmetry_patch_v1", "assumptionsConfirmed": True,
            "parameters": {"boundaryLoopId": "B001", "reconstructionMode": "RESEARCH_HYPOTHESIS",
                           "symmetryPlane": {"normal": [1, 0, 0], "offsetMm": 0, "source": "user_confirmed"},
                           "localSymmetry": {"seamGapMm": .5, "transitionMm": 6, "collarTension": 1}},
            "selectionContext": {"assetVersionId": "research-v", "revision": 1,
                                 "preserveObservedGeometry": True, "source": "USER_PROVIDED",
                                 "selections": [{"boundaryLoopId": "B001", "role": "REPAIR"}]}}


def test_registered_worker_executes_research_hypothesis_with_full_publication_checks(tmp_path):
    path = tmp_path/"damaged.glb"
    damaged().write_glb(path)
    raw = path.read_bytes()
    request = research_request()
    analysis = analyze_file(raw, request, tmp_path/"analysis").result["analysis"]
    assert "local_symmetry_patch_v1" in analysis["conditionalStrategies"]
    result = repair_file(raw, request, tmp_path/"result")
    q = result.result["quality"]
    assert q["checksPassed"] and q["reconstructionMode"] == "RESEARCH_HYPOTHESIS"
    assert q["fit"]["registeredProductionStrategy"]
    assert q["shapeAccuracy"] == "NOT_EVALUATED"
    assert q["observedVerticesMaxDeltaMm"] == 0 and q["observedFacesPreserved"]
    assert q["localPatchQuality"]["localIntersection"]["status"] == "PASS"
    assert q["exportRoundtrip"]["localPatchQuality"]["localIntersection"]["status"] == "PASS"
    assert q["exportRoundtrip"]["checksPassed"]
    original, _ = load_mesh(raw, "glb", "m", "Y")
    final, _ = load_mesh(result.files["preview"].read_bytes(), "glb", "m", "Y")
    assert final.appearance is not None and original.appearance is not None
    assert np.array_equal(final.appearance.face_uv[:len(original.faces)], original.appearance.face_uv)
    assert q["appearance"]["texturesPreserved"] is False


@pytest.mark.parametrize("change", ["opening", "unsaved", "precision", "unknown", "boolean", "revision"])
def test_registered_research_method_refuses_scope_or_parameter_bypass(tmp_path, change):
    path = tmp_path/"damaged.glb"
    damaged().write_glb(path)
    request = research_request()
    if change == "opening":
        request["selectionContext"]["selections"][0]["role"] = "OPENING"
    elif change == "unsaved":
        request["selectionContext"] = {}
    elif change == "precision":
        request["parameters"]["reconstructionMode"] = "PRECISE_ORIGINAL"
    elif change == "unknown":
        request["parameters"]["localSymmetry"]["script"] = "arbitrary"
    elif change == "boolean":
        request["parameters"]["localSymmetry"]["seamGapMm"] = True
    else:
        request["contextRevision"] = 99
    with pytest.raises(ValueError):
        repair_file(path.read_bytes(), request, tmp_path/"result")

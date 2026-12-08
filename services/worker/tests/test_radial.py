from pathlib import Path
import copy

import numpy as np
import pytest

pytest.importorskip("scipy")
pytest.importorskip("triangle")

from aifix_worker.geometry.pipeline import analyze_file, load_mesh, repair_file
from aifix_worker.geometry.radial import repair_radial

FIXTURE = Path(__file__).resolve().parents[3] / "tests/fixtures/models/radial-shell-damaged.glb"


def payload():
    return {
        "assetVersionId": "radial-v1", "inputFormat": "glb", "units": "m", "upAxis": "Y",
        "strategy": "radial_shell_patch_v1", "assumptionsConfirmed": True,
        "parameters": {"boundaryLoopIds": ["B001", "B002"]}, "contextRevision": 2,
        "selectionContext": {
            "assetVersionId": "radial-v1", "revision": 2, "source": "USER_PROVIDED",
            "preserveObservedGeometry": True,
            "selections": [{"boundaryLoopId": item, "role": "REPAIR"} for item in ("B001", "B002")],
        },
    }


def test_observed_only_pair_preflight_and_real_worker_repair(tmp_path):
    raw = FIXTURE.read_bytes()
    request = payload()
    analysis = analyze_file(raw, request, tmp_path / "analysis").result["analysis"]
    assert "radial_shell_patch_v1" in analysis["supportedStrategies"]
    for loop in analysis["boundaryLoops"]:
        fit = loop["methodEligibility"]["radial_shell_patch_v1"]
        assert fit["eligible"] and fit["boundaryLoopIds"] == ["B001", "B002"]
        assert fit["fit"]["shellFits"]["outer"]["holdoutDirections"] == 4
    repaired = repair_file(raw, request, tmp_path / "repair")
    quality = repaired.result["quality"]
    assert quality["observedVerticesMaxDeltaMm"] == 0
    assert quality["observedFacesPreserved"] and quality["checksPassed"]
    assert quality["exportRoundtrip"]["checksPassed"]
    assert quality["after"]["boundaryEdgeCount"] == 0
    assert quality["exportRoundtrip"]["topology"]["nonManifoldEdgeCount"] == 0
    assert quality["fit"]["minimumSampledWallGapMm"] > .2
    assert quality["shapeAccuracy"] == "NOT_EVALUATED"
    assert quality["usesGroundTruth"] is False
    original, _ = load_mesh(raw, "glb", "m", "Y")
    candidate, _ = load_mesh(repaired.files["candidate"].read_bytes(), "obj", "mm", "Y")
    np.testing.assert_allclose(candidate.vertices[:len(original.vertices)], original.vertices, atol=1e-10)
    assert raw == FIXTURE.read_bytes()


@pytest.mark.parametrize("change", ["opening", "missing", "duplicate", "unknown", "unsaved", "revision"])
def test_pair_scope_is_independently_enforced(tmp_path, change):
    request = copy.deepcopy(payload())
    if change == "opening":
        request["selectionContext"]["selections"][1]["role"] = "OPENING"
    elif change == "missing":
        request["parameters"] = {"boundaryLoopIds": ["B001"]}
    elif change == "duplicate":
        request["parameters"] = {"boundaryLoopIds": ["B001", "B001"]}
    elif change == "unknown":
        request["parameters"] = {"boundaryLoopIds": ["B001", "B999"]}
    elif change == "unsaved":
        request["selectionContext"] = {}
    else:
        request["contextRevision"] = 3
    with pytest.raises(ValueError):
        repair_file(FIXTURE.read_bytes(), request, tmp_path / change)


def test_large_object_is_rejected_before_triangle_allocation():
    mesh, _ = load_mesh(FIXTURE.read_bytes(), "glb", "m", "Y")
    mesh.vertices *= 100
    with pytest.raises(ValueError, match="PRETRIANGULATION_BUDGET"):
        repair_radial(mesh, ["B001", "B002"])

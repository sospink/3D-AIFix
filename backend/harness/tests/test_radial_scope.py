import json

import pytest
from aifix_harness.contracts import PlanInput, enforce_context_constraints, parse_draft


def draft():
    return {
        "assetVersionId": "v", "strategy": "radial_shell_patch_v1",
        "requiresHumanConfirmation": True, "usesGPU": False, "candidateCount": 1,
        "assumptions": ["仅规则环向内外壳实算通过"], "rationale": "两条边界已明确",
        "parameters": {"boundaryLoopIds": ["B001", "B002"]},
    }


def bound(role="REPAIR", eligible=True):
    return PlanInput.model_validate({
        "projectId": "p", "assetVersionId": "v", "goal": "明确修复B001/B002内外壳",
        "evidenceSource": "MESH_ANALYSIS",
        "analysis": {"kind": "MESH_ANALYSIS", "assetVersionId": "v", "boundaryLoops": [
            {"id": item, "methodEligibility": {"radial_shell_patch_v1": {
                "eligible": eligible, "boundaryLoopIds": ["B001", "B002"],
            }}} for item in ("B001", "B002")]},
        "selectionContext": {"assetVersionId": "v", "revision": 1, "source": "USER_PROVIDED",
                             "preserveObservedGeometry": True, "selections": [
                                 {"boundaryLoopId": "B001", "role": "REPAIR"},
                                 {"boundaryLoopId": "B002", "role": role}]},
    })


def test_radial_draft_requires_measured_pair_and_saved_roles():
    parsed = parse_draft(json.dumps(draft()), "v")
    assert enforce_context_constraints(parsed, bound())["strategy"] == "radial_shell_patch_v1"
    assert enforce_context_constraints(parsed, bound("OPENING"))["strategy"] == "manual_review"
    assert enforce_context_constraints(parsed, bound(eligible=False))["strategy"] == "manual_review"


@pytest.mark.parametrize("parameters", [
    {}, {"boundaryLoopIds": ["B001", "B001"]}, {"boundaryLoopIds": ["B001", "B002", "B003"]},
    {"boundaryLoopIds": ["B001", "bad"]},
    {"boundaryLoopIds": ["B001", "B002"], "boundaryLoopId": "B001"},
])
def test_radial_parameter_shape_cannot_be_guessed_or_mixed(parameters):
    value = draft() | {"parameters": parameters}
    with pytest.raises(ValueError):
        parse_draft(json.dumps(value), "v")

import json
import pytest
from aifix_harness.contracts import PlanInput, enforce_context_constraints, parse_draft


def draft():
    return {"assetVersionId": "v", "strategy": "local_symmetry_patch_v1",
            "requiresHumanConfirmation": True, "usesGPU": False, "candidateCount": 1,
            "assumptions": ["明确研究用途的局部对应部件先验，不保证真实原貌"],
            "rationale": "conditionalStrategies已登记，用户确认平面并指定REPAIR目标",
            "parameters": {"boundaryLoopId": "B001", "reconstructionMode": "RESEARCH_HYPOTHESIS",
                           "symmetryPlane": {"normal": [1, 0, 0], "offsetMm": 0, "source": "user_confirmed"},
                           "localSymmetry": {"seamGapMm": .5, "transitionMm": 6, "collarTension": 1}}}


def bound(role="REPAIR", enabled=True):
    return PlanInput.model_validate({
        "projectId": "p", "assetVersionId": "v", "goal": "明确研究用途局部补建",
        "evidenceSource": "MESH_ANALYSIS", "analysis": {
            "kind": "MESH_ANALYSIS", "assetVersionId": "v", "boundaryLoops": [{"id": "B001"}],
            "conditionalStrategies": ["local_symmetry_patch_v1"] if enabled else []},
        "selectionContext": {"assetVersionId": "v", "revision": 1, "source": "USER_PROVIDED",
                             "preserveObservedGeometry": True,
                             "selections": [{"boundaryLoopId": "B001", "role": role}]},
    })


def test_conditional_research_method_requires_registered_prior_and_saved_target():
    parsed = parse_draft(json.dumps(draft()), "v")
    assert enforce_context_constraints(parsed, bound())["strategy"] == "local_symmetry_patch_v1"
    assert enforce_context_constraints(parsed, bound("OPENING"))["strategy"] == "manual_review"
    assert enforce_context_constraints(parsed, bound(enabled=False))["strategy"] == "manual_review"


@pytest.mark.parametrize("change", ["mode", "plane", "target", "range", "mixed"])
def test_harness_rejects_unbounded_or_precision_scope(change):
    value = draft()
    if change == "mode":
        value["parameters"]["reconstructionMode"] = "PRECISE"
    elif change == "plane":
        value["parameters"].pop("symmetryPlane")
    elif change == "target":
        value["parameters"].pop("boundaryLoopId")
    elif change == "range":
        value["parameters"]["localSymmetry"]["seamGapMm"] = 20
    else:
        value["strategy"] = "planar_patch_v1"
    with pytest.raises(ValueError):
        parse_draft(json.dumps(value), "v")

import json
import pytest
from aifix_harness.contracts import PlanInput, compact_context, enforce_context_constraints, parse_draft


def payload():
    return {
        "projectId": "p", "assetVersionId": "v", "goal": "修复B001", "contextRevision": 1,
        "evidenceSource": "MESH_ANALYSIS", "analysis": {"kind": "MESH_ANALYSIS",
            "assetVersionId": "v", "boundaryLoops": [{"id": "B001", "methodEligibility": {
                "freeform_patch_v1": {"eligible": True}}}]},
        "selectionContext": {"assetVersionId": "v", "revision": 1, "source": "USER_PROVIDED",
                             "preserveObservedGeometry": True,
                             "selections": [{"boundaryLoopId": "B001", "role": "REPAIR"}]},
        "repairFeedback": {"parentTaskId": "task", "rootTaskId": "root", "round": 1,
            "assetVersionId": "v", "contextRevision": 1, "status": "FAILED",
            "strategy": "freeform_patch_v1", "parameters": {"boundaryLoopId": "B001"},
            "errorCode": "FREEFORM_OBSERVED_HOLDOUT_FAILED", "quality": None,
            "source": "PERSISTED_REPAIR_TASK_RESULT"},
    }


def draft():
    return {"assetVersionId": "v", "strategy": "freeform_patch_v1",
            "requiresHumanConfirmation": True, "usesGPU": False, "candidateCount": 1,
            "assumptions": ["局部曲面可用"], "rationale": "依据实际检查重新规划",
            "parameters": {"boundaryLoopId": "B001",
                           "freeform": {"smoothing": .002, "maxDeviationMm": .15, "targetEdgeMm": 1.0}}}


def test_feedback_keeps_actual_evidence_and_freeform_obeys_saved_scope():
    model = PlanInput.model_validate(payload())
    parsed = parse_draft(json.dumps(draft()), "v")
    assert enforce_context_constraints(parsed, model)["strategy"] == "freeform_patch_v1"
    compact = compact_context(model)
    assert compact["repairFeedback"]["errorCode"] == "FREEFORM_OBSERVED_HOLDOUT_FAILED"
    raw = payload()
    raw["selectionContext"]["selections"][0]["role"] = "OPENING"
    assert enforce_context_constraints(parsed, PlanInput.model_validate(raw))["strategy"] == "manual_review"
    raw["selectionContext"]["selections"][0]["role"] = "REPAIR"
    raw["analysis"]["boundaryLoops"][0]["methodEligibility"]["freeform_patch_v1"]["eligible"] = False
    assert enforce_context_constraints(parsed, PlanInput.model_validate(raw))["strategy"] == "manual_review"


@pytest.mark.parametrize("patch", [{"round": 3}, {"assetVersionId": "other"}, {"contextRevision": 2},
                                  {"status": "RUNNING"}, {"source": "USER_PROVIDED"}])
def test_feedback_rejects_unbound_or_nonterminal_evidence(patch):
    raw = payload()
    raw["repairFeedback"].update(patch)
    with pytest.raises(ValueError):
        PlanInput.model_validate(raw)


@pytest.mark.parametrize("patch", [{"smoothing": -.1}, {"maxDeviationMm": 3}, {"script": "anything"}])
def test_model_cannot_escape_registered_parameter_bounds(patch):
    raw = draft()
    raw["parameters"]["freeform"].update(patch)
    with pytest.raises(ValueError):
        parse_draft(json.dumps(raw), "v")

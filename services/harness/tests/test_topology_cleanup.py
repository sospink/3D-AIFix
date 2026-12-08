import json

import pytest

from aifix_harness.contracts import PlanInput, enforce_context_constraints, parse_draft


def draft(parameters):
    return json.dumps(dict(assetVersionId="v", strategy="topology_cleanup_v1", parameters=parameters,
                          assumptions=["仅清理退化面"], rationale="输入存在退化面", candidateCount=1,
                          requiresHumanConfirmation=True, usesGPU=False))


@pytest.mark.parametrize("parameters", [{}, {"removeDegenerateFaces": "true"}, {"removeDegenerateFaces": False},
                                        {"removeDegenerateFaces": True, "boundaryLoopId": "B001"}])
def test_requires_explicit_topology_only_operation(parameters):
    with pytest.raises(ValueError):
        parse_draft(draft(parameters), "v")


def test_cleanup_uses_measured_evidence_without_boundary_selection():
    parsed = parse_draft(draft({"removeDegenerateFaces": True}), "v")
    evidence = {"kind": "MESH_ANALYSIS", "assetVersionId": "v", "supportedStrategies": ["topology_cleanup_v1"],
                "topologyCleanup": {"eligible": True}, "boundaryLoops": []}
    payload = PlanInput.model_validate({"projectId": "p", "assetVersionId": "v", "goal": "清理拓扑",
                                       "evidenceSource": "MESH_ANALYSIS", "analysis": evidence})
    assert enforce_context_constraints(parsed, payload)["strategy"] == "topology_cleanup_v1"
    assert enforce_context_constraints(parsed, payload.model_copy(update={"analysis": evidence | {
        "topologyCleanup": {"eligible": False}}}))["strategy"] == "manual_review"

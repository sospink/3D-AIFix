import json
import math
import pytest
from aifix_harness.contracts import (
    PlanInput, compact_context, normalize_harness_json, parse_draft,
)
from aifix_harness.runner import HarnessApi, child_environment, run_once
import httpx


def draft():
    return dict(assetVersionId="v2", strategy="manual_review", assumptions=["摘要需要验证"],
                requiresHumanConfirmation=True, usesGPU=False, candidateCount=1, rationale="证据不足")


def test_draft_rejects_unapproved_execution_and_wrong_versions():
    assert parse_draft(json.dumps(draft()), "v2")["strategy"] == "manual_review"
    for change in ({"assetVersionId": "v1"}, {"requiresHumanConfirmation": False},
                   {"requiresHumanConfirmation": 1},
                   {"usesGPU": True}, {"candidateCount": 4}, {"candidateCount": True},
                   {"strategy": "run_shell"}, {"unexpected": True}, {"assumptions": [""]}):
        with pytest.raises(ValueError):
            parse_draft(json.dumps(draft() | change), "v2")
    with pytest.raises(ValueError):
        parse_draft("```json\n{}\n```", "v2")


def test_child_never_inherits_business_credentials(monkeypatch):
    monkeypatch.setenv("HARNESS_PROVIDER", "deepseek")
    for name in ("DB_PASSWORD", "S3_SECRET_KEY", "WORKER_TOKEN", "HARNESS_TOKEN", "UIX_MCP_TOKEN"):
        monkeypatch.setenv(name, "private-test-value")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "local-test-key")
    env = child_environment("/tmp/test-home")
    assert env["DEEPSEEK_API_KEY"] == "local-test-key"
    assert env["HOME"] == "/tmp/test-home"
    assert not any(name in env for name in (
        "DB_PASSWORD", "S3_SECRET_KEY", "WORKER_TOKEN", "HARNESS_TOKEN", "UIX_MCP_TOKEN"))


def test_planner_uses_harness_gateway_and_reports_failure_without_payload():
    calls = []

    def transport(request):
        calls.append((request.url.path, json.loads(request.content)))
        if request.url.path.endswith("/claim"):
            return httpx.Response(200, json={"data": {
                "id": "task-1", "leaseToken": "lease", "payload": {},
            }})
        return httpx.Response(200, json={"data": {"accepted": True}})

    api = HarnessApi("http://api", "private", "runner", httpx.MockTransport(transport))
    try:
        def fail(*args):
            raise ValueError("provider secret must not appear in failure payload")
        assert run_once(api, execute=fail)
        assert calls[-1] == ("/internal/harness/tasks/task-1/fail", {
            "leaseToken": "lease", "errorCode": "HARNESS_PLAN_FAILED"})
        assert calls[0][1]["capabilities"] == ["AGENT_PLAN"]
    finally:
        api.http.close()


def test_input_marks_unverified_summary():
    with pytest.raises(ValueError):
        PlanInput.model_validate({"projectId": "p", "assetVersionId": "v"})


def test_real_analysis_is_version_bound_and_large_geometry_is_not_sent_to_llm():
    payload = PlanInput.model_validate({
        "projectId": "p", "assetVersionId": "v1", "goal": "repair",
        "evidenceSource": "MESH_ANALYSIS",
        "analysis": {"kind": "MESH_ANALYSIS", "assetVersionId": "v1",
                     "boundaryLoops": [{"id": "B001", "edgeCount": 30,
                                        "points": [[1, 2, 3]], "vertexIndices": [0, 1, 2]}]},
    })
    context = compact_context(payload)
    assert context["analysis"]["boundaryLoops"] == [{"id": "B001", "edgeCount": 30}]
    with pytest.raises(ValueError, match="ANALYSIS_VERSION_MISMATCH"):
        PlanInput.model_validate(payload.model_dump() | {"assetVersionId": "v2"})


def test_proxy_child_does_not_inherit_the_deepseek_credential(monkeypatch):
    monkeypatch.setenv("HARNESS_PROVIDER", "proxy")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "unrelated-private-key")
    monkeypatch.setenv("AI_PROXY_API_KEY", "selected-private-key")
    env = child_environment("/tmp/test-home")
    assert "DEEPSEEK_API_KEY" not in env
    assert env["AI_PROXY_API_KEY"] == "selected-private-key"


def test_runtime_transport_only_normalizes_negative_zero_and_rejects_nonfinite_numbers():
    original = {"fit": {"axis": [-0.0, 1.0, -0.0], "radiusMm": 28.000000000000533,
                        "residualMm": 2.518873998269555e-12}, "flag": False}
    normalized = normalize_harness_json(original)
    assert math.copysign(1, original["fit"]["axis"][0]) == -1
    assert math.copysign(1, normalized["fit"]["axis"][0]) == 1
    assert normalized["fit"]["radiusMm"] == original["fit"]["radiusMm"]
    assert normalized["fit"]["residualMm"] == original["fit"]["residualMm"]
    assert normalized["flag"] is False
    for value in (float("nan"), float("inf"), float("-inf")):
        with pytest.raises(ValueError, match="NON_FINITE_HARNESS_JSON_NUMBER"):
            normalize_harness_json({"nested": [value]})
    with pytest.raises(ValueError, match="NON_JSON_HARNESS_VALUE"):
        normalize_harness_json({"nested": object()})

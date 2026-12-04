import json
import pytest
from aifix_harness.contracts import PlanInput, parse_draft
from aifix_harness.runner import HarnessApi, child_environment, run_once
import httpx


def draft():
    return dict(assetVersionId="v2", strategy="manual_review", assumptions=["摘要需要验证"],
                requiresHumanConfirmation=True, usesGPU=False, candidateCount=1, rationale="证据不足")


def test_draft_rejects_unapproved_execution_and_wrong_versions():
    assert parse_draft(json.dumps(draft()), "v2")["strategy"] == "manual_review"
    for change in ({"assetVersionId": "v1"}, {"requiresHumanConfirmation": False},
                   {"usesGPU": True}, {"candidateCount": 4}, {"candidateCount": True},
                   {"strategy": "run_shell"}, {"unexpected": True}, {"assumptions": [""]}):
        with pytest.raises(ValueError):
            parse_draft(json.dumps(draft() | change), "v2")
    with pytest.raises(ValueError):
        parse_draft("```json\n{}\n```", "v2")


def test_child_never_inherits_business_credentials(monkeypatch):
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

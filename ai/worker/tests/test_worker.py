import httpx
import pytest
from aifix_worker.client import WorkerApi
from aifix_worker.config import Settings
from aifix_worker.runner import run_once


def test_claim_and_complete_use_bearer_and_lease():
    calls = []
    def handle(request):
        assert request.headers["Authorization"] == "Bearer " + "t" * 40
        calls.append(request.url.path)
        if request.url.path.endswith("/claim"):
            return httpx.Response(200, json={"data": {"id": "task-1", "type": "SYSTEM_PROBE",
                "payload": {}, "leaseToken": "lease-1", "leaseSeconds": 30}})
        if request.url.path.endswith("/complete"):
            import json
            body = json.loads(request.content)
            assert body["leaseToken"] == "lease-1"
            assert body["result"]["kind"] == "SYSTEM_PROBE"
            assert "python" in body["result"]
        return httpx.Response(200, json={"data": {"accepted": True}})
    api = WorkerApi(Settings("http://localhost", "t" * 40, "worker-1"), httpx.MockTransport(handle))
    try:
        assert run_once(api)
        assert calls[-1].endswith("/complete")
    finally:
        api.close()


def test_no_task_returns_without_fake_completion():
    def handle(request):
        return httpx.Response(204) if request.url.path.endswith("/claim") else httpx.Response(200, json={"data": {}})
    api = WorkerApi(Settings("http://localhost", "t" * 40, "worker-1"), httpx.MockTransport(handle))
    try:
        assert run_once(api) is False
    finally:
        api.close()


def test_missing_token_rejected(monkeypatch):
    monkeypatch.setenv("WORKER_TOKEN", "short")
    monkeypatch.setenv("AIFIX_ENV_FILE", "/nonexistent")
    with pytest.raises(ValueError, match="WORKER_TOKEN"):
        Settings.from_env()

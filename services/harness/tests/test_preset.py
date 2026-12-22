import json
import os
import threading

import httpx
import pytest

from aifix_harness import __main__ as entry
from aifix_harness.contracts import PlanInput
from aifix_harness.managed_settings import PRESET_MODEL, load_model_settings, preset_mode
from aifix_harness.preset import _MESH_1221, preset_plan
from aifix_harness.runner import HarnessApi, child_environment, execute_vision_bounded, run_once
from test_vision import image_payload, task_payload

MULTI = "multi_boundary_patch_v1"
ASSEMBLY = "caec97d102fdb7889157024f30f9d2fb7326b857be91e72498e3dbe182e2fbef"


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    monkeypatch.setenv("AIFIX_PRESET_MODE", "true")

    def no_sdk(*args, **kwargs):
        pytest.fail("preset mode must never spawn an SDK process")

    monkeypatch.setattr("aifix_harness.runner.subprocess.Popen", no_sdk)


def assembly():
    ids = [f"B{i:03}" for i in range(1, 8)]
    return {
        "projectId": "p", "assetVersionId": "v", "goal": "修复", "evidenceSource": "MESH_ANALYSIS",
        "analysis": {
            "kind": "MESH_ANALYSIS", "assetVersionId": "v", "source": {"sha256": ASSEMBLY},
            "supportedStrategies": [MULTI],
            "multiBoundaryPatch": {"eligible": True, "boundaryLoopIds": ids},
            "boundaryLoops": [
                {"id": name, "edgeCount": count}
                for name, count in zip(ids, [8, 16, 8, 13, 3, 14, 8], strict=True)
            ],
        },
        "selectionContext": {
            "assetVersionId": "v", "source": "USER_PROVIDED", "revision": 3,
            "preserveObservedGeometry": True,
            "selections": [{"boundaryLoopId": key, "role": "REPAIR"} for key in ids],
        },
        "contextRevision": 3,
    }


def draft(inputs):
    return preset_plan(PlanInput.model_validate(inputs))["draft"]


def test_keyless_start_ignores_saved_cloud_config_and_still_requires_local_auth(
        monkeypatch, tmp_path):
    (tmp_path / "model").mkdir()
    (tmp_path / "model/model.json").write_text("not a readable model profile")
    monkeypatch.setenv("AIFIX_SETTINGS_DIR", str(tmp_path))
    monkeypatch.setenv("AIFIX_ENV_FILE", str(tmp_path / "nonexistent"))
    for name in ("HARNESS_ENABLED", "HARNESS_PROVIDER", "AI_PROXY_MODEL", "AI_PROXY_BASE_URL",
                 "AI_PROXY_API_KEY", "DEEPSEEK_API_KEY"):
        monkeypatch.setenv(name, "old-live-configuration")
    load_model_settings()
    assert os.environ["AI_PROXY_MODEL"] == PRESET_MODEL
    assert not any(k in os.environ for k in ("AI_PROXY_API_KEY", "DEEPSEEK_API_KEY"))
    assert "AI_PROXY_API_KEY" not in child_environment(str(tmp_path))
    monkeypatch.setattr("sys.argv", ["aifix-harness", "--once"])
    monkeypatch.delenv("HARNESS_TOKEN", raising=False)
    with pytest.raises(SystemExit, match="HARNESS_TOKEN"):
        entry.main()
    monkeypatch.setenv("HARNESS_TOKEN", "x" * 32)
    monkeypatch.setattr(entry, "run_once", lambda api, timeout: False)
    entry.main()
    monkeypatch.setenv("AIFIX_PRESET_MODE", "typo")
    with pytest.raises(ValueError):
        preset_mode()


def test_claim_assembly_and_submit_verified_unapproved_draft(monkeypatch, tmp_path):
    monkeypatch.setenv("HARNESS_TRACE_ROOT", str(tmp_path / "traces"))
    payload = assembly()
    ids = payload["analysis"]["multiBoundaryPatch"]["boundaryLoopIds"]
    params = {"boundaryLoopIds": ids, "removeDegenerateFaces": True}
    option = {"strategy": MULTI, "parameters": params}
    payload["autoRecognition"] = option | {"options": [option]}
    payload["presetMode"] = True
    calls = []

    def transport(request):
        calls.append((request.url.path, json.loads(request.content)))
        if request.url.path.endswith("/claim"):
            return httpx.Response(200, json={"data": {
                "id": "a", "leaseToken": "lease", "payload": payload, "type": "AGENT_PLAN",
            }})
        return httpx.Response(204)

    api = HarnessApi("http://api", "token", "test", httpx.MockTransport(transport))
    with api.http:
        assert run_once(api)
    assert len(calls) == 2
    assert calls[0][1]["capabilities"] == ["AGENT_PLAN", "REFERENCE_VISION", "PRESET_V1"]
    endpoint, completion = calls[1]
    assert endpoint.endswith("/a/complete")
    assert completion["leaseToken"] == "lease"
    result = completion["result"]
    assert result["model"] == PRESET_MODEL and result["observedToolNames"] == []
    assert not (tmp_path / "traces").exists()
    plan = result["draft"]
    assert plan["requiresHumanConfirmation"] and not plan["usesGPU"]
    assert plan["strategy"] == MULTI and plan["parameters"] == params
    assert "预置演示" in plan["rationale"] and "共 70 条边" in plan["rationale"]


@pytest.mark.parametrize(("flag", "marker"), [
    ("false", True), ("true", False), ("true", "true"), ("true", 1), ("true", None),
])
def test_mode_mismatch_fails_before_fetch_or_dispatch(monkeypatch, flag, marker):
    monkeypatch.setenv("AIFIX_PRESET_MODE", flag)
    calls = []

    def transport(request):
        calls.append(request.url.path)
        if request.url.path.endswith("/claim"):
            return httpx.Response(200, json={"data": {
                "id": "t", "type": "REFERENCE_VISION", "leaseToken": "lease",
                "payload": task_payload() | {"presetMode": marker},
            }})
        return httpx.Response(204)

    api = HarnessApi("http://api", "token", "runner", httpx.MockTransport(transport))
    with api.http:
        assert run_once(api)
    assert calls == ["/internal/harness/tasks/claim", "/internal/harness/tasks/t/fail"]


def test_explicit_scope_feedback_and_reference_conflict():
    payload = assembly()
    roles = payload["selectionContext"]["selections"]
    roles[-1]["role"] = "OPENING"
    approved_scope = draft(payload)
    assert approved_scope["parameters"]["boundaryLoopIds"] == [x["boundaryLoopId"] for x in roles[:-1]]
    feedback = {
        "parentTaskId": "t", "rootTaskId": "r", "round": 1, "assetVersionId": "v",
        "contextRevision": 3, "status": "FAILED", "strategy": MULTI,
        "parameters": approved_scope["parameters"], "source": "PERSISTED_REPAIR_TASK_RESULT",
    }
    assert draft(payload | {"repairFeedback": feedback})["strategy"] == "manual_review"
    reference = {
        "kind": "DIMENSION", "assetVersionId": "v", "source": "USER_PROVIDED", "title": "实测",
        "createdAt": "2026-01-01T12:00:00Z", "createdBy": "operator", "visualAnalysisPerformed": False,
    }
    references = [
        reference | {"id": str(n), "dimensions": [{"label": "长", "value": n, "unit": "mm"}]}
        for n in (1, 2)
    ]
    assert draft(payload | {"references": references})["strategy"] == "manual_review"
    roles.pop()
    assert draft(payload)["strategy"] == "manual_review"


def test_no_cross_file_or_unmeasured_fallback():
    payload = assembly() | {"assetName": "Mesh 1221"}
    payload["analysis"]["source"]["sha256"] = "f" * 64
    assert "Mesh 1221" not in draft(payload)["rationale"]
    payload["analysis"]["multiBoundaryPatch"]["eligible"] = False
    assert draft(payload)["strategy"] == "manual_review"
    payload["analysis"]["source"]["sha256"] = (
        "a997d8fd6e0e66faeae56d8b6d0814d7714cc007eff9e20c5741f58cb6196cc3"
    )
    assert "独立扫描" in draft(payload)["rationale"]


def test_reference_plan_requires_measured_working_mesh_and_human_confirmation():
    payload = assembly()
    analysis = payload["analysis"]
    analysis["source"]["sha256"] = _MESH_1221["torsoSha256"]
    before = draft(payload)
    assert before["strategy"] == "manual_review"
    assert "内置前臂参考" in before["rationale"]
    analysis["presetAssembly"] = _MESH_1221 | {"fragmentSha256": "f" * 64}
    assert draft(payload)["strategy"] == "manual_review"
    analysis["presetAssembly"] = _MESH_1221.copy()
    ready = draft(payload)
    assert ready["strategy"] == MULTI and ready["requiresHumanConfirmation"]
    assert "独立扫描" in ready["rationale"] and "共 70 条边" in ready["rationale"]


def test_reference_hash_binds_explanation_without_external_vision():
    pending = threading.Event()
    task = task_payload() | {"model": PRESET_MODEL}
    image = image_payload()
    unseen = execute_vision_bounded(task, image, pending, 30)
    assert "没有预置说明" in unseen["result"]["observations"][0]
    assert "32 × 32" in unseen["result"]["observations"][0]
    task["sourceSha256"] = "26ec865053854f5f8b5bf1856e74f324c2b1d73e38b322bbe78d62d4ebd61d7e"
    known = execute_vision_bounded(task, image, pending, 30)
    assert "右前臂" in known["result"]["observations"][0]
    assert "imageBase64" not in known
    with pytest.raises(ValueError):
        execute_vision_bounded(task_payload(), image, pending, 30)
    pending.set()
    with pytest.raises(TimeoutError):
        execute_vision_bounded(task, image, pending, 30)

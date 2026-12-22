import json

from aifix_harness.contracts import PlanInput, compact_context
from aifix_harness.history_metadata import write_history_metadata
from aifix_harness.planning_context import admission_prompt, planning_metrics


def context():
    return PlanInput.model_validate({
        "projectId": "project", "assetVersionId": "version", "goal": "只补B001",
        "evidenceSource": "MESH_ANALYSIS", "analysisSummary": "重复的实算摘要" * 100,
        "analysis": {"kind": "MESH_ANALYSIS", "assetVersionId": "version",
                     "boundaryLoops": [{"id": "B001", "points": [[1, 2, 3]],
                                        "vertexIndices": [3, 4, 5]}]},
        "assetName": "青釉笔筒", "projectName": "案上", "planId": "plan",
    })


def test_admission_defers_measurements_to_guarded_tool_without_losing_context():
    payload = context()
    tool = compact_context(payload)
    prompt = admission_prompt(payload, tool)
    assert "get_asset_analysis" in prompt and "get_repair_methods" in prompt
    assert "青釉笔筒" in prompt
    assert "boundaryLoops" not in prompt and "重复的实算摘要" not in prompt
    assert "analysisSummary" not in tool
    assert tool["analysis"]["boundaryLoops"] == [{"id": "B001"}]
    assert tool["assetVersionId"] == "version"
    assert "assetName" not in tool
    metrics = planning_metrics(payload, tool, prompt, [])
    assert metrics["initialPromptBytes"] < metrics["repeatedContextBaselineBytes"]
    assert metrics["providerReportedUsage"]["totalTokens"] is None
    assert metrics["costEvaluated"] is False


def test_usage_records_actual_provider_fields_without_inventing_tokens():
    payload = context()
    tool = compact_context(payload)
    events = [{"type": "assistant/message", "data": {"usage": {
        "inputTokens": 100, "outputTokens": 20, "totalTokens": 150, "cacheReadTokens": 30}}},
        {"type": "assistant/message", "data": {"usage": {"inputTokens": 50, "totalTokens": 60}}},
        {"type": "assistant/message", "data": {"usage": {"inputTokens": True}}}]
    usage = planning_metrics(payload, tool, admission_prompt(payload, tool), events)["providerReportedUsage"]
    assert usage == {"inputTokens": 150, "outputTokens": 20, "totalTokens": 210, "cacheReadTokens": 30}


def test_diagnostic_labels_never_rewrite_native_log_or_retain_secret_fields(tmp_path):
    session = "plan-task-real"
    log = tmp_path / "sessions/workspace" / session / "session.v4.jsonl"
    log.parent.mkdir(parents=True)
    raw = b'{"native":"original"}\n'
    log.write_bytes(raw)
    write_history_metadata(tmp_path, session, {
        "assetName": "青釉笔筒", "projectId": "project", "planId": "plan",
        "password": "must-not-copy", "goal": "must-not-copy",
    }, "task-real", None, True)
    metadata = tmp_path / "metadata" / (session + ".json")
    labels = json.loads(metadata.read_text())
    assert labels["assetName"] == "青釉笔筒" and labels["taskId"] == "task-real"
    assert "must-not-copy" not in metadata.read_text()
    assert log.read_bytes() == raw
    assert metadata.stat().st_mode & 0o777 == 0o600
    write_history_metadata(tmp_path, "plan-no-log", {}, None, None, False)
    assert not (tmp_path / "metadata/plan-no-log.json").exists()

"""Actual official bundled runtime against a loopback-only deterministic LLM fixture."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import threading
import pytest
from aifix_harness.runner import execute_bounded


@pytest.fixture(autouse=True)
def isolated_native_history(monkeypatch, tmp_path):
    monkeypatch.setenv("HARNESS_TRACE_ROOT", str(tmp_path / "traces"))


@pytest.mark.parametrize("route", ["deepseek", "proxy"])
@pytest.mark.parametrize("mesh_analysis", [False, True])
def test_official_harness_boots_calls_only_business_tools_and_returns_draft(
        monkeypatch, route, mesh_analysis, tmp_path):
    requests = []
    draft = {
        "assetVersionId": "scan-v2", "strategy": "manual_review",
        "assumptions": ["输入为测试摘要，尚未验证网格"],
        "requiresHumanConfirmation": True, "usesGPU": False,
        "candidateCount": 1, "rationale": "需要实际分析后再确定修复方法",
    }

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            requests.append((self.path, body))
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            if route == "proxy":
                if len(requests) == 1:
                    delta = {"role": "assistant", "content": None, "tool_calls": [
                        {"index": 0, "id": "analysis-1", "type": "function", "function": {
                            "name": "get_asset_analysis",
                            "arguments": '{"asset_version_id":"scan-v2"}'}},
                        {"index": 1, "id": "methods-1", "type": "function", "function": {
                            "name": "get_repair_methods", "arguments": "{}"}},
                    ]}
                    finish = "tool_calls"
                else:
                    delta = {"role": "assistant", "content": json.dumps(draft, ensure_ascii=False)}
                    finish = "stop"
                for part in [
                    {"id": "local-fixture", "object": "chat.completion.chunk", "created": 1,
                     "model": "fixture-model", "choices": [{"index": 0, "delta": delta,
                                                           "finish_reason": None}]},
                    {"id": "local-fixture", "object": "chat.completion.chunk", "created": 1,
                     "model": "fixture-model", "choices": [{"index": 0, "delta": {},
                                                           "finish_reason": finish}],
                     "usage": {"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150}},
                ]:
                    self.wfile.write(("data: " + json.dumps(part) + "\n\n").encode())
                self.wfile.write(b"data: [DONE]\n\n")
                self.wfile.flush()
                return
            events = [{
                "type": "message_start", "message": {
                    "id": "local-fixture", "model": "fixture-model",
                    "usage": {"input_tokens": 100, "output_tokens": 0},
                },
            }]
            if len(requests) == 1:
                for index, name, args in [
                    (0, "get_asset_analysis", {"asset_version_id": "scan-v2"}),
                    (1, "get_repair_methods", {}),
                ]:
                    events += [
                        {"type": "content_block_start", "index": index, "content_block": {
                            "type": "tool_use", "id": f"call-{index}", "name": name, "input": {}}},
                        {"type": "content_block_delta", "index": index, "delta": {
                            "type": "input_json_delta", "partial_json": json.dumps(args)}},
                        {"type": "content_block_stop", "index": index},
                    ]
                finish = "tool_use"
            else:
                events += [
                    {"type": "content_block_start", "index": 0,
                     "content_block": {"type": "text", "text": ""}},
                    {"type": "content_block_delta", "index": 0, "delta": {
                        "type": "text_delta", "text": json.dumps(draft, ensure_ascii=False)}},
                    {"type": "content_block_stop", "index": 0},
                ]
                finish = "end_turn"
            events += [
                {"type": "message_delta", "delta": {"stop_reason": finish},
                 "usage": {"output_tokens": 50}},
                {"type": "message_stop"},
            ]
            for part in events:
                self.wfile.write(("event: " + part["type"] + "\ndata: " +
                                  json.dumps(part) + "\n\n").encode())
            self.wfile.flush()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    monkeypatch.setenv("DEEPSEEK_BASE_URL", f"http://127.0.0.1:{server.server_port}/v1")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "loopback-fixture-only")
    monkeypatch.setenv("DEEPSEEK_MODEL", "fixture-model")
    monkeypatch.setenv("HARNESS_PROVIDER", route)
    monkeypatch.setenv("AI_PROXY_BASE_URL", f"http://127.0.0.1:{server.server_port}/v1")
    monkeypatch.setenv("AI_PROXY_API_KEY", "loopback-fixture-only")
    monkeypatch.setenv("AI_PROXY_MODEL", "fixture-model")
    try:
        payload = {
            "projectId": "test-project", "assetVersionId": "scan-v2",
            "goal": "补齐侧壁", "analysisSummary": "这是用户提供的摘要",
            "evidenceSource": "USER_PROVIDED_SUMMARY",
        }
        if mesh_analysis:
            payload.update(evidenceSource="MESH_ANALYSIS", analysis={
                "kind": "MESH_ANALYSIS", "assetVersionId": "scan-v2",
                "boundaryLoops": [{
                    "id": "B001",
                    "methodEligibility": {"cylindrical_patch_v1": {
                        "eligible": True, "fit": {
                            "axis": [-0.0, 1.0, -0.0], "fitted_axis": [-0.0, 1.0, -0.0],
                            "radiusMm": 28.000000000000533,
                            "maxRadialResidualMm": 2.518873998269555e-12,
                        },
                    }},
                }],
            })
            payload["selectionContext"] = {
                "assetVersionId": "scan-v2", "revision": 4,
                "selections": [{"boundaryLoopId": "B001", "role": "REPAIR",
                                "name": "待补缺口", "note": "人工指定"}],
                "preserveObservedGeometry": True, "protectionNote": "保持扫描观测不变",
                "source": "USER_PROVIDED",
            }
            payload["contextRevision"] = 4
            payload["references"] = [{
                "id": "image-ref-1", "assetVersionId": "scan-v2", "kind": "IMAGE",
                "title": "人工参考图", "description": "人员描述物品外观；本轮未自动识图",
                "dimensions": [], "source": "USER_PROVIDED", "visualAnalysisPerformed": False,
                "createdAt": "2026-12-06T01:00:00Z", "createdBy": "operator",
                "file": {
                    "id": "reference-file-1", "name": "reference.png", "format": "png",
                    "mimeType": "image/png", "byteSize": 120, "sha256": "a" * 64,
                    "width": 640, "height": 480,
                },
            }]
            metadata = {
                "assetVersionId": "scan-v2", "source": "USER_PROVIDED",
                "visualAnalysisPerformed": False, "createdAt": "2026-12-06T01:00:00Z",
                "createdBy": "operator",
            }
            payload["references"].extend([
                metadata | {"id": "note-ref-2", "kind": "NOTE", "title": "人工说明",
                            "description": "保持所有已观测几何，参考图仅人工查看", "dimensions": []},
                metadata | {"id": "dimension-ref-3", "kind": "DIMENSION", "title": "声明尺寸",
                            "description": "用户声明，非实测",
                            "dimensions": [{"label": "外径", "value": 56, "unit": "mm"}]},
            ])
        result = execute_bounded(payload, threading.Event(), 45)
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)
    assert result["draft"] == draft | {"parameters": {}}
    assert result["harnessVersion"] == "0.2.3a3"
    assert result["observedToolNames"] == ["get_asset_analysis", "get_repair_methods"]
    # Current official SDK emits v4; retention must preserve that original format.
    logs = list((tmp_path / "traces/sessions").glob("*/*/session.v4.jsonl"))
    assert len(logs) == 1 and logs[0].stat().st_size > 0
    if route == "proxy" and mesh_analysis:
        # Original Web consumes genuine SDK history without rewriting its events.
        import asyncio
        import socket
        import httpx
        from aifix_harness.native import NativeConsole

        async def read_original_history():
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                port = sock.getsockname()[1]
            native = NativeConsole(port)
            try:
                await native.start()
                async with httpx.AsyncClient(trust_env=False) as client:
                    response = await client.post(
                        native.origin + "/api/session/list", headers=native.headers(), json={
                            "type": "client-request", "rpcId": "history", "method": "session/list",
                            "payload": {"args": {"_request": {}}},
                        })
                    value = response.json()["result"]
                    assert value["ok"] is True
                    assert len(value["value"]["items"]) == 1
                    assert logs[0].parent.name in response.text
            finally:
                await native.stop()
        asyncio.run(read_original_history())
    assert len(requests) == 2
    for path, body in requests:
        assert path == ("/v1/messages" if route == "deepseek" else "/v1/chat/completions")
        assert {(tool["name"] if route == "deepseek" else tool["function"]["name"])
                for tool in body["tools"]} == {
            "get_asset_analysis", "get_repair_methods"}
        # Session logs and plugin inventory are not attached to model requests.
        assert "session_logs" not in body
    messages = requests[-1][1]["messages"]
    outputs = ([block for message in messages for block in message["content"]
                if isinstance(block, dict) and block.get("type") == "tool_result"]
               if route == "deepseek" else [
                   message for message in messages if message["role"] == "tool"])
    assert len(outputs) == 2
    decoded = []
    for output in outputs:
        assert output.get("is_error") is not True
        content = output["content"]
        text = (content if isinstance(content, str) else
                "".join(block["text"] for block in content if block["type"] == "text"))
        # Parsing the actual model-visible tool result verifies success, not just invocation.
        decoded.append(json.loads(text))
    analysis_result = next(output for output in decoded if "evidenceSource" in output)
    assert analysis_result["evidenceSource"] == (
        "MESH_ANALYSIS" if mesh_analysis else "USER_PROVIDED_SUMMARY")
    assert any("methods" in output for output in decoded)
    if mesh_analysis:
        assert analysis_result["selectionContext"]["revision"] == 4
        assert analysis_result["selectionContext"]["selections"][0]["role"] == "REPAIR"
        ref = analysis_result["references"][0]
        assert ref["id"] == "image-ref-1" and ref["assetVersionId"] == "scan-v2"
        assert ref["file"]["sha256"] == "a" * 64
        assert ref["evidenceSource"] == "USER_PROVIDED_REFERENCE"
        assert ref["visualAnalysisPerformed"] is False
        assert analysis_result["references"][1]["kind"] == "NOTE"
        assert analysis_result["references"][1]["description"] == \
            "保持所有已观测几何，参考图仅人工查看"
        assert analysis_result["references"][2]["dimensions"] == \
            [{"label": "外径", "value": 56, "unit": "mm"}]
        assert all(item["evidenceSource"] == "USER_PROVIDED_REFERENCE"
                   for item in analysis_result["references"])
        assert "contentUrl" not in json.dumps(analysis_result)
        assert "image_url" not in json.dumps(requests)
        # The original retained native trace carries IDs/version/hash as actual context.
        history = logs[0].read_text()
        assert "image-ref-1" in history and "a" * 64 in history and "scan-v2" in history
        fit = analysis_result["analysis"]["boundaryLoops"][0]["methodEligibility"][
            "cylindrical_patch_v1"]["fit"]
        assert fit["radiusMm"] == 28.000000000000533
        assert fit["maxRadialResidualMm"] == 2.518873998269555e-12
        for key in ("axis", "fitted_axis"):
            assert fit[key] == [0.0, 1.0, 0.0]
            assert all(math.copysign(1, item) > 0 for item in fit[key])


def test_real_child_is_stopped_at_deadline(monkeypatch):
    monkeypatch.setenv("HARNESS_PROVIDER", "deepseek")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "loopback-fixture-only")
    monkeypatch.setenv("DEEPSEEK_MODEL", "fixture-model")
    monkeypatch.setenv("DEEPSEEK_BASE_URL", "http://127.0.0.1:1/v1")
    with pytest.raises(TimeoutError):
        execute_bounded({
            "projectId": "test-project", "assetVersionId": "scan-v2",
            "goal": "test", "analysisSummary": "test",
            "evidenceSource": "USER_PROVIDED_SUMMARY",
        }, threading.Event(), 0)

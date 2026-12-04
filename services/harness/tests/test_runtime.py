"""Actual official bundled runtime against a loopback-only deterministic LLM fixture."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import threading
import pytest
from aifix_harness.runner import execute_bounded


def test_official_harness_boots_calls_only_business_tools_and_returns_draft(monkeypatch):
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
    try:
        result = execute_bounded({
            "projectId": "test-project", "assetVersionId": "scan-v2",
            "goal": "补齐侧壁", "analysisSummary": "这是用户提供的摘要",
            "evidenceSource": "USER_PROVIDED_SUMMARY",
        }, threading.Event(), 45)
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)
    assert result["draft"] == draft
    assert result["harnessVersion"] == "0.2.3a3"
    assert result["observedToolNames"] == ["get_asset_analysis", "get_repair_methods"]
    assert len(requests) == 2
    for path, body in requests:
        assert path == "/v1/messages"
        assert {tool["name"] for tool in body["tools"]} == {
            "get_asset_analysis", "get_repair_methods"}
        # Session logs and plugin inventory are not attached to model requests.
        assert "session_logs" not in body
    messages = requests[-1][1]["messages"]
    outputs = [block for message in messages for block in message["content"]
               if isinstance(block, dict) and block.get("type") == "tool_result"]
    assert len(outputs) == 2
    assert any("USER_PROVIDED_SUMMARY" in str(message) for message in outputs)


def test_real_child_is_stopped_at_deadline(monkeypatch):
    monkeypatch.setenv("DEEPSEEK_API_KEY", "loopback-fixture-only")
    monkeypatch.setenv("DEEPSEEK_MODEL", "fixture-model")
    monkeypatch.setenv("DEEPSEEK_BASE_URL", "http://127.0.0.1:1/v1")
    with pytest.raises(TimeoutError):
        execute_bounded({
            "projectId": "test-project", "assetVersionId": "scan-v2",
            "goal": "test", "analysisSummary": "test",
            "evidenceSource": "USER_PROVIDED_SUMMARY",
        }, threading.Event(), 0)

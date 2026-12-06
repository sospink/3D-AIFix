"""Schema, lease transport and actual pinned SDK image-path checks."""
import base64
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import threading

import httpx
import pytest

from aifix_harness.runner import HarnessApi, execute_vision_bounded, run_once
from aifix_harness.vision_contracts import (
    MAX_IMAGE_BYTES, VisionImage, VisionTaskInput, image_from_response, jpeg_dimensions,
    parse_observation, vision_result,
)

# Generated with Java ImageIO from an opaque red 32x32 BufferedImage. It is a
# synthetic fixture, has no user pixels and requires no imaging dependency.
JPEG_BASE64 = (
    "/9j/4AAQSkZJRgABAgAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsL"
    "DBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/"
    "2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIy"
    "MjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAgACADASIAAhEBAxEB/8QA"
    "HwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUF"
    "BAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkK"
    "FhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1"
    "dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXG"
    "x8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEB"
    "AQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAEC"
    "AxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRom"
    "JygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOE"
    "hYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU"
    "1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDi6KKK+ZP3"
    "EKKKKACiiigAooooA//Z"
)
JPEG = base64.b64decode(JPEG_BASE64)


@pytest.fixture(autouse=True)
def enabled_vision_flags(monkeypatch):
    monkeypatch.setenv("HARNESS_VISION_ENABLED", "true")
    monkeypatch.setenv("HARNESS_VISION_PROXY_SUPPORTED", "true")


def task_payload():
    return {
        "requestId": "vision-request-1", "projectId": "project-1", "assetId": "asset-1",
        "assetVersionId": "version-1", "referenceId": "reference-1",
        "sourceSha256": "a" * 64, "contextRevision": 3, "provider": "proxy",
        "model": "fixture-vision-model", "consentAt": "2026-12-06T01:00:00Z",
        "evidenceSource": "USER_PROVIDED_REFERENCE_IMAGE",
    }


def image_payload():
    return {"normalizedSha256": hashlib.sha256(JPEG).hexdigest(), "mimeType": "image/jpeg",
            "byteSize": len(JPEG), "width": 32, "height": 32, "imageBase64": JPEG_BASE64}


def observation():
    return {"observations": ["可见红色方形区域"], "uncertainties": ["无法判断实物类别"],
            "limitations": ["单图不能证明尺寸、扫描精度或隐藏原貌"]}


def image_headers(**change):
    return httpx.Headers({
        "content-type": "image/jpeg", "x-image-sha256": hashlib.sha256(JPEG).hexdigest(),
        "x-source-sha256": "a" * 64, "x-image-width": "32", "x-image-height": "32",
    } | change)


def test_strict_vision_identity_consent_image_hash_and_no_image_in_result():
    task = VisionTaskInput.model_validate(task_payload())
    image = VisionImage.model_validate(image_payload())
    assert jpeg_dimensions(JPEG) == (32, 32)
    assert image_from_response(task, JPEG, image_headers()) == image
    result = vision_result(task, image, observation())
    assert result["kind"] == "REFERENCE_VISION"
    assert result["sourceSha256"] == "a" * 64
    assert result["normalizedSha256"] == hashlib.sha256(JPEG).hexdigest()
    assert "imageBase64" not in json.dumps(result)
    assert "data:image" not in json.dumps(result)
    assert result["result"] == observation()


@pytest.mark.parametrize("change", [
    {"provider": "deepseek"}, {"contextRevision": True}, {"contextRevision": -1},
    {"consentAt": "2026-12-06T01:00:00"}, {"consentAt": "not-a-date"},
    {"evidenceSource": "MESH_ANALYSIS"}, {"sourceSha256": "not-a-hash"},
    {"imageBase64": JPEG_BASE64}, {"consent": False},
])
def test_task_schema_rejects_wrong_provider_identity_or_unrecorded_consent(change):
    with pytest.raises(ValueError):
        VisionTaskInput.model_validate(task_payload() | change)


@pytest.mark.parametrize("change", [
    {"width": 768 + 1}, {"height": 0}, {"byteSize": MAX_IMAGE_BYTES + 1},
    {"byteSize": len(JPEG) + 1}, {"width": 31},
    {"normalizedSha256": "f" * 64}, {"mimeType": "image/png"},
    {"imageBase64": JPEG_BASE64 + "\n"}, {"imageBase64": "invalid-base64"},
    {"unexpected": "anything"},
])
def test_image_schema_rejects_budget_mime_hash_size_and_dimension_mismatch(change):
    with pytest.raises(ValueError):
        VisionImage.model_validate(image_payload() | change)


@pytest.mark.parametrize("value", [
    {}, observation() | {"observations": []}, observation() | {"observations": [""]},
    observation() | {"observations": [" "]}, observation() | {"observations": ["x" * 501]},
    observation() | {"uncertainties": ["x"] * 7},
    observation() | {"limitations": []}, observation() | {"parameters": {"execute": True}},
    observation() | {"observations": [1]}, observation() | {"uncertainties": "none"},
])
def test_vision_output_is_bounded_plain_observations_not_repair_instructions(value):
    with pytest.raises(ValueError):
        parse_observation(json.dumps(value))
    assert parse_observation(json.dumps(observation())) == observation()


def test_model_json_wrappers_and_duplicate_keys_are_refused():
    with pytest.raises(ValueError):
        parse_observation("```json\n" + json.dumps(observation()) + "\n```")
    with pytest.raises(ValueError, match="DUPLICATE_VISION_FIELD"):
        parse_observation('{"observations":["a"],"observations":["b"],'
                          '"uncertainties":[],"limitations":["x"]}')


def test_header_identity_and_actual_image_bytes_must_match():
    task = VisionTaskInput.model_validate(task_payload())
    for headers in (
        image_headers(**{"x-source-sha256": "b" * 64}),
        image_headers(**{"x-image-sha256": "b" * 64}),
        image_headers(**{"x-image-width": "31"}),
        image_headers(**{"content-type": "text/html"}),
    ):
        with pytest.raises(ValueError):
            image_from_response(task, JPEG, headers)


def test_gateway_claims_capabilities_and_fetches_only_current_leased_image(monkeypatch):
    monkeypatch.setenv("HARNESS_PROVIDER", "proxy")
    calls = []
    task = {"id": "vision-task", "type": "REFERENCE_VISION", "leaseToken": "private-lease",
            "payload": task_payload()}

    def transport(request):
        calls.append(request)
        if request.url.path.endswith("/claim"):
            return httpx.Response(200, json={"data": task})
        if request.url.path.endswith("/vision-image"):
            assert request.headers["X-Task-Lease"] == "private-lease"
            return httpx.Response(200, content=JPEG, headers=image_headers())
        return httpx.Response(200, json={"data": {"accepted": True}})

    def execute(payload, image, cancelled, seconds, **metadata):
        assert metadata["task_id"] == "vision-task"
        return vision_result(VisionTaskInput.model_validate(payload),
                             VisionImage.model_validate(image), observation())

    api = HarnessApi("http://api", "private-harness-token", "runner", httpx.MockTransport(transport))
    try:
        assert run_once(api, vision_execute=execute)
    finally:
        api.http.close()
    assert json.loads(calls[0].content)["capabilities"] == ["AGENT_PLAN", "REFERENCE_VISION"]
    assert calls[-1].url.path.endswith("/complete")
    completed = json.loads(calls[-1].content)
    assert completed["result"]["kind"] == "REFERENCE_VISION"
    assert JPEG_BASE64 not in json.dumps(completed)
    assert "private-harness-token" not in json.dumps(completed)


def test_bad_image_fetch_fails_once_without_model_call_or_sensitive_failure_detail(monkeypatch):
    monkeypatch.setenv("HARNESS_PROVIDER", "proxy")
    calls = []

    def transport(request):
        calls.append(request)
        if request.url.path.endswith("/claim"):
            return httpx.Response(200, json={"data": {
                "id": "bad-image", "type": "REFERENCE_VISION", "leaseToken": "lease",
                "payload": task_payload(),
            }})
        if request.url.path.endswith("/vision-image"):
            return httpx.Response(200, content=JPEG, headers=image_headers(
                **{"x-source-sha256": "b" * 64}))
        return httpx.Response(200, json={"data": {"accepted": True}})

    def forbidden(*args, **kwargs):
        raise AssertionError("Bad image identity must not call a model")

    api = HarnessApi("http://api", "private", "runner", httpx.MockTransport(transport))
    try:
        assert run_once(api, vision_execute=forbidden)
    finally:
        api.http.close()
    assert calls[-1].url.path.endswith("/fail")
    assert json.loads(calls[-1].content) == {"leaseToken": "lease",
                                            "errorCode": "HARNESS_VISION_FAILED"}
    assert len(calls) == 3


def test_large_or_cancelled_image_transport_is_refused():
    for content, headers, cancel in (
        (JPEG, image_headers(**{"content-length": str(MAX_IMAGE_BYTES + 1)}), False),
        (b"x" * (MAX_IMAGE_BYTES + 1), image_headers(), False),
        (JPEG, image_headers(), True),
    ):
        api = HarnessApi("http://api", "private", "runner", httpx.MockTransport(
            lambda request: httpx.Response(200, content=content, headers=headers)))
        cancelled = threading.Event()
        if cancel:
            cancelled.set()
        try:
            with pytest.raises((ValueError, TimeoutError)):
                api.vision_image({"id": "t", "leaseToken": "l"},
                                 VisionTaskInput.model_validate(task_payload()), cancelled)
        finally:
            api.http.close()


def test_vision_model_mismatch_is_refused_before_starting_sdk(monkeypatch):
    monkeypatch.setenv("HARNESS_PROVIDER", "proxy")
    monkeypatch.setenv("AI_PROXY_MODEL", "different-model")
    with pytest.raises(ValueError, match="VISION_PROVIDER_OR_MODEL_MISMATCH"):
        execute_vision_bounded(task_payload(), image_payload(), threading.Event(), 30)


@pytest.mark.parametrize("flag", ["HARNESS_VISION_ENABLED", "HARNESS_VISION_PROXY_SUPPORTED"])
def test_disabled_or_unverified_route_never_advertises_or_calls_vision(monkeypatch, flag):
    monkeypatch.setenv("HARNESS_PROVIDER", "proxy")
    monkeypatch.setenv(flag, "false")
    calls = []

    def transport(request):
        calls.append(json.loads(request.content))
        return httpx.Response(200, json={"data": None})

    api = HarnessApi("http://api", "private", "runner", httpx.MockTransport(transport))
    try:
        assert api.claim() is None
    finally:
        api.http.close()
    assert calls[0]["capabilities"] == ["AGENT_PLAN"]
    with pytest.raises(ValueError, match="HARNESS_VISION_DISABLED"):
        execute_vision_bounded(task_payload(), image_payload(), threading.Event(), 30)


@pytest.mark.parametrize("tool_attempt", [False, True])
def test_actual_native_sdk_sends_one_jpeg_and_never_retains_global_history(
        tmp_path, monkeypatch, tool_attempt):
    requests = []
    trace_root = tmp_path / "global-history"
    monkeypatch.setenv("HARNESS_TRACE_ROOT", str(trace_root))
    monkeypatch.setenv("HARNESS_PROVIDER", "proxy")
    monkeypatch.setenv("AI_PROXY_API_KEY", "loopback-fixture-only")
    monkeypatch.setenv("AI_PROXY_MODEL", "fixture-vision-model")

    def no_retention(*args, **kwargs):
        raise AssertionError("Vision must never call retain_native_history")
    monkeypatch.setattr("aifix_harness.runner.retain_native_history", no_retention)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            requests.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            if tool_attempt:
                delta = {"role": "assistant", "content": None, "tool_calls": [{
                    "index": 0, "id": "forbidden", "type": "function",
                    "function": {"name": "bash", "arguments": '{"command":"echo forbidden"}'},
                }]}
                finish = "tool_calls"
            else:
                delta = {"role": "assistant", "content": json.dumps(observation())}
                finish = "stop"
            for value in (
                {"id": "vision-fixture", "object": "chat.completion.chunk", "created": 1,
                 "model": "fixture-vision-model", "choices": [
                     {"index": 0, "delta": delta, "finish_reason": None}]},
                {"id": "vision-fixture", "object": "chat.completion.chunk", "created": 1,
                 "model": "fixture-vision-model", "choices": [
                     {"index": 0, "delta": {}, "finish_reason": finish}],
                 "usage": {"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150}},
            ):
                self.wfile.write(("data: " + json.dumps(value) + "\n\n").encode())
            self.wfile.write(b"data: [DONE]\n\n")
            self.wfile.flush()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    monkeypatch.setenv("AI_PROXY_BASE_URL", f"http://127.0.0.1:{server.server_port}/v1")
    try:
        if tool_attempt:
            with pytest.raises(ValueError, match="HARNESS_VISION_EXECUTION_FAILED"):
                execute_vision_bounded(task_payload(), image_payload(), threading.Event(), 45)
        else:
            result = execute_vision_bounded(task_payload(), image_payload(), threading.Event(), 45)
            assert result["result"] == observation()
            assert result["normalizedSha256"] == hashlib.sha256(JPEG).hexdigest()
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)
    assert len(requests) == 1
    assert not requests[0].get("tools")
    images = [block for message in requests[0]["messages"] for block in message["content"]
              if isinstance(message["content"], list)
              and isinstance(block, dict) and block.get("type") == "image_url"]
    assert len(images) == 1
    assert images[0]["image_url"]["url"].startswith("data:image/jpeg;base64,")
    assert not trace_root.exists()


def test_actual_vision_process_is_killed_on_deadline_without_history(monkeypatch, tmp_path):
    monkeypatch.setenv("HARNESS_PROVIDER", "proxy")
    monkeypatch.setenv("AI_PROXY_API_KEY", "loopback-fixture-only")
    monkeypatch.setenv("AI_PROXY_BASE_URL", "http://127.0.0.1:1/v1")
    monkeypatch.setenv("AI_PROXY_MODEL", "fixture-vision-model")
    monkeypatch.setenv("HARNESS_TRACE_ROOT", str(tmp_path / "traces"))
    with pytest.raises(TimeoutError):
        execute_vision_bounded(task_payload(), image_payload(), threading.Event(), .05)
    assert not (tmp_path / "traces").exists()


def test_already_cancelled_vision_never_starts_a_process(monkeypatch):
    monkeypatch.setenv("HARNESS_PROVIDER", "proxy")
    cancelled = threading.Event()
    cancelled.set()

    def forbidden(*args, **kwargs):
        raise AssertionError("Cancelled vision task must not start an SDK process")
    monkeypatch.setattr("aifix_harness.runner.subprocess.Popen", forbidden)
    with pytest.raises(TimeoutError):
        execute_vision_bounded(task_payload(), image_payload(), cancelled, 30)

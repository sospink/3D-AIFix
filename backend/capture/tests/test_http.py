from __future__ import annotations

from email import policy
from email.parser import BytesParser
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import threading
from urllib.parse import parse_qs

import pytest

from aifix_capture.client import Api
from aifix_capture.errors import StopSync
from aifix_capture.state import State
from aifix_capture.sync import Sync


@pytest.fixture
def platform():
    state = {"calls": [], "session": None, "created": 0, "keys": set(),
             "lose_create": False, "lose_complete": False, "reject": None}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def send(self, status, data=None):
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            if self.path.endswith("/auth/login") and status == 200:
                self.send_header("Set-Cookie", "SESSION=test-cookie; HttpOnly; Path=/")
            self.end_headers()
            self.wfile.write(json.dumps({"data": data}).encode())

        def dispatch(self):
            state["calls"].append((self.command, self.path))
            length = int(self.headers.get("Content-Length", 0))
            body = self.rfile.read(length)
            if self.path.endswith("/auth/csrf"):
                self.send(200, {"headerName": "X-CSRF-TOKEN", "token": "csrf-fixture"})
                return
            if self.command != "GET":
                assert self.headers.get("X-CSRF-TOKEN") == "csrf-fixture"
            if self.path.endswith("/auth/login"):
                form = parse_qs(body.decode())
                assert form == {"username": ["test"], "password": ["test-only-password"]}
                self.send(200, {"authenticated": True})
                return
            if self.path.endswith("/auth/session"):
                assert "SESSION=test-cookie" in self.headers.get("Cookie", "")
                self.send(200, {"authenticated": True, "username": "test"})
                return
            if state["reject"]:
                self.send(state["reject"], {"error": "must-not-print-secret"})
                return
            assert "SESSION=test-cookie" in self.headers.get("Cookie", "")
            if self.path.endswith("/upload-sessions"):
                payload = json.loads(body)
                key = payload.pop("idempotencyKey")
                state["keys"].add(key)
                if state["session"] is None:
                    state["session"] = payload | {
                        "id": "session1", "status": "OPEN", "chunkSizeBytes": 8 * 1024 * 1024,
                        "chunkCount": 1, "uploadedChunks": [], "uploadedBytes": 0,
                    }
                if state["lose_create"]:
                    state["lose_create"] = False
                    self.send(503)
                else:
                    self.send(201, state["session"])
            elif self.path.endswith("/chunks/0"):
                content_type = self.headers["Content-Type"]
                message = BytesParser(policy=policy.default).parsebytes(
                    f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode() + body)
                values = {part.get_param("name", header="content-disposition"):
                          part.get_payload(decode=True) for part in message.iter_parts()}
                assert values["sha256"].decode() == hashlib.sha256(values["file"]).hexdigest()
                state["session"]["uploadedChunks"] = [
                    {"index": 0, "sizeBytes": len(values["file"]), "sha256": values["sha256"].decode()}]
                state["session"]["uploadedBytes"] = len(values["file"])
                self.send(200, state["session"])
            elif self.path.endswith("/complete"):
                if state["session"]["status"] != "COMPLETED":
                    state["created"] += 1
                    state["session"]["status"] = "COMPLETED"
                    state["session"]["assetId"] = "asset1"
                if state["lose_complete"]:
                    state["lose_complete"] = False
                    self.send(503)
                else:
                    self.send(200, {"id": "asset1"})
            elif self.path.endswith("/session1"):
                self.send(200, state["session"])
            elif self.path.endswith("/auth/logout"):
                self.send(200, {})
            else:
                self.send(404)

        do_GET = dispatch
        do_POST = dispatch
        do_PUT = dispatch

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_port}/api/v1", state
    server.shutdown()
    server.server_close()
    thread.join(timeout=2)


@pytest.mark.parametrize("lost", ["lose_create", "lose_complete"])
def test_real_http_cookie_csrf_and_lost_write_response_recover_same_asset(platform, tmp_path, lost):
    url, remote = platform
    remote[lost] = True
    root = tmp_path / "export"
    root.mkdir()
    (root / "lid.obj").write_bytes(b"v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n")
    events = []
    api = Api(url)
    assert api.login("test", "test-only-password") == "test"
    with State(tmp_path / "state") as state:
        runner = Sync(api, state, root, "project", units="mm", up_axis="Y", emit=events.append,
                      stable_seconds=0.1, sleep=lambda _: None)
        assert runner.run_once()["completed"] == 1
    assert remote["created"] == 1 and len(remote["keys"]) == 1
    api.logout()
    api.close()
    assert events[-2]["note"].endswith("不代表AI修复已完成")


@pytest.mark.parametrize("status", [401, 403, 429])
def test_auth_permission_and_rate_limits_stop_without_blind_retry(platform, tmp_path, status):
    url, remote = platform
    root = tmp_path / "export"
    root.mkdir()
    (root / "lid.obj").write_bytes(b"mesh")
    api = Api(url)
    api.login("test", "test-only-password")
    remote["calls"].clear()
    remote["reject"] = status
    with State(tmp_path / "state") as state:
        sync = Sync(api, state, root, "project", units="mm", up_axis="Y",
                    emit=lambda _: None, stable_seconds=0.1, sleep=lambda _: None)
        with pytest.raises(StopSync) as caught:
            sync.run_once()
        assert "must-not-print-secret" not in str(caught.value)
    assert remote["calls"] == [
        ("GET", "/api/v1/auth/csrf"), ("POST", "/api/v1/upload-sessions")]
    api.close()

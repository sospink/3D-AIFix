#!/usr/bin/env python3
"""Independent live console negatives. No task claims, prompts, tools or model calls."""
from __future__ import annotations

import asyncio
import json
from pathlib import Path
import secrets
import sys
import time
import uuid

import aiohttp
import httpx

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from dev import environment  # noqa: E402
from negative_api import Client, decoded, ensure  # noqa: E402


async def revoked_socket(url: str, cookie: str, revoke):
    """Use an idle socket: never submit any RPC or model prompt."""
    started = time.monotonic()
    async with aiohttp.ClientSession(cookie_jar=aiohttp.DummyCookieJar(),
                                     trust_env=False) as http:
        socket = await http.ws_connect(url, headers={"Cookie": cookie, "Host": "localhost:8091"},
                                       origin="http://localhost:8091")
        revoke()
        try:
            async with asyncio.timeout(12):
                while True:
                    message = await socket.receive()
                    if message.type in (aiohttp.WSMsgType.CLOSE, aiohttp.WSMsgType.CLOSED,
                                        aiohttp.WSMsgType.ERROR):
                        break
        finally:
            await socket.close()
    return round(time.monotonic() - started, 2)


def main():
    config = environment()
    java = config.get("HARNESS_API_URL", "http://127.0.0.1:8080").rstrip("/")
    gateway = "http://127.0.0.1:" + config.get("HARNESS_CONSOLE_PORT", "8091")
    native = "http://127.0.0.1:" + config.get("HARNESS_NATIVE_PORT", "3081")
    run_id = uuid.uuid4().hex[:10]
    out = ROOT / ".run/native-console-negative" / run_id
    out.mkdir(parents=True, exist_ok=True)
    report = {"runId": run_id, "source": "INDEPENDENT_LIVE_NATIVE_CONSOLE",
              "modelCallsMade": False, "taskClaimsMade": False, "checks": [], "status": "RUNNING"}
    admin = Client(java + "/api/v1")
    viewer = Client(java + "/api/v1")
    temporary = Client(java + "/api/v1")
    wire = httpx.Client(base_url=gateway, timeout=15, trust_env=False,
                        headers={"Host": "localhost:8091"})
    accounts = []
    project_id = ""

    def passed(name, **details):
        report["checks"].append({"name": name, "status": "PASS", **details})
        print("PASS " + name, flush=True)

    def cookie(client):
        return "; ".join(f"{item.name}={item.value}" for item in client.http.cookies.jar)

    def get(path, expected, client=None, headers=None):
        response = wire.get(path, headers={**({"Cookie": cookie(client)} if client else {}),
                                           **(headers or {})})
        ensure(response.status_code in expected, f"{path}: HTTP {response.status_code}, expected {expected}")
        return response

    try:
        admin.login(config["APP_ADMIN_USERNAME"], config["APP_ADMIN_PASSWORD"])
        for label, role, client in (("admin", "ADMIN", temporary), ("viewer", "MEMBER", viewer)):
            username = f"console_{run_id}_{label}"
            password = "C9!" + secrets.token_urlsafe(24)
            admin.call("POST", "/users", expected=(201,), json_body={
                "username": username, "displayName": "原生控制台独立负测", "password": password, "role": role,
            })
            accounts.append(username)
            client.login(username, password)
        project = decoded(temporary.call("POST", "/projects", expected=(201,), json_body={
            "name": "原生只读控制台独立负测 " + run_id, "description": "只验证权限与撤权，不运行AI",
        }))
        project_id = project["id"]
        temporary.call("PUT", f"/projects/{project_id}/members/{accounts[1]}",
                       json_body={"role": "VIEWER"})
        mount = f"/harness-native/{project_id}/"
        status = decoded(admin.call("GET", f"/agent/console/status?projectId={project_id}"))
        ensure(status["available"] is True, "Console is not ready; start the authorized service before running this test")
        ensure(status["scope"] == "GLOBAL_ADMIN_DIAGNOSTICS", "Unexpected console scope")
        passed("existing_admin_and_ready_readonly_profile")

        get(mount, (401,))
        get(mount, (403,), viewer)
        viewer.call("GET", f"/agent/console/authorize?projectId={project_id}", expected=(403,))
        get("/harness-native/missing-independent-project/", (403, 404), temporary)
        temporary.call("POST", "/agent/console/launch", expected=(403,),
                       json_body={"projectId": project_id}, csrf=False)
        passed("anonymous_member_missing_project_and_missing_csrf_denied")

        html = get(mount, (200,), temporary)
        ensure("__DSH_BOOT__" in html.text and '"owner":false' in html.text,
               "Original native boot is missing or does not declare non-owner")
        ensure("set-cookie" not in html.headers, "Native response must not set browser cookies")
        for name, value in config.items():
            if not any(marker in name for marker in ("PASSWORD", "API_KEY", "TOKEN", "SECRET")):
                continue
            ensure(not value or value.encode() not in html.content, "Native HTML exposed private environment material")
        passed("original_native_html_nonowner_and_no_private_material")

        for path in ("connect", "files", "upload", "export"):
            get(mount + path, (403,), temporary)
        for endpoint in ("session/prompt", "session/cancel", "session/create", "workspace/create",
                         "workspace/delete", "settings/update", "settings/replace", "settings/mutate",
                         "settings/openSettingsDocument", "pluginManager/install",
                         "workspaceFiles/read", "terminal/create", "credentials/describe"):
            response = wire.post(mount + "api/" + endpoint,
                                 headers={"Cookie": cookie(temporary)}, json={})
            ensure(response.status_code == 403, "Mutating native route was not denied: " + endpoint)
        get(mount, (403,), temporary, {"Origin": "https://untrusted.invalid"})
        get(mount + "?token=not-a-real-token", (400,), temporary)
        get(mount, (403,), temporary, {"Host": "untrusted.invalid"})
        passed("native_mutations_exchange_files_origin_query_and_host_denied")

        # No session ID or payload is invented: only the explicitly read-only list method.
        response = wire.post(mount + "api/session/list", headers={"Cookie": cookie(temporary)},
                             json={"type": "client-request", "rpcId": run_id,
                                   "method": "session/list", "payload": {"args": {"_request": {}}}})
        ensure(response.status_code == 200, "Native read-only list RPC is not reachable")
        ensure(response.json().get("result", {}).get("ok") is True, "Native list RPC did not succeed")
        mismatch = wire.post(mount + "api/session/list", headers={"Cookie": cookie(temporary)},
                             json={"type": "client-request", "rpcId": run_id,
                                   "method": "session/prompt", "payload": {"args": {}}})
        ensure(mismatch.status_code == 200 and
               mismatch.json().get("result", {}).get("error", {}).get("code") == "gateway/bad-request",
               "Read-only path accepted a mismatched mutating RPC method")
        settings = wire.post(mount + "api/settings/describe", headers={"Cookie": cookie(temporary)},
                             json={"type": "client-request", "rpcId": run_id,
                                   "method": "settings/describe", "payload": {"args": {}}})
        ensure(settings.status_code == 200 and settings.json().get("result", {}).get("ok") is True,
               "Read-only native settings metadata is unavailable")
        for name, value in config.items():
            if not any(marker in name for marker in ("PASSWORD", "API_KEY", "TOKEN", "SECRET")):
                continue
            ensure(not value or value.encode() not in settings.content,
                   "Read-only settings description exposed private environment material")
        passed("original_readonly_list_rpc")

        direct = httpx.get(native + "/", timeout=5, trust_env=False)
        ensure(direct.status_code in (401, 403), "Direct native port admits an anonymous peer")
        passed("direct_native_port_requires_private_internal_authentication")

        ws_url = gateway.replace("http:", "ws:", 1) + mount + "api/remote.mux"
        seconds = asyncio.run(revoked_socket(ws_url, cookie(temporary), lambda:
            admin.call("PATCH", "/users/" + accounts[0], json_body={"role": "MEMBER"})))
        get(mount, (401, 403), temporary)
        passed("idle_websocket_and_http_revoke_after_role_demotion", closeSeconds=seconds)
        report["status"] = "PASS"
    except Exception as error:
        # Never serialize response bodies, cookies, exception messages or credentials.
        report["status"] = "FAIL"
        report["failureCategory"] = type(error).__name__
        print("FAIL " + type(error).__name__, flush=True)
    finally:
        if project_id:
            try:
                admin.call("DELETE", "/projects/" + project_id, expected=(204, 200))
            except Exception:
                report["cleanupProjectPending"] = True
        for username in reversed(accounts):
            try:
                admin.call("DELETE", "/users/" + username, expected=(204, 200))
            except Exception:
                report.setdefault("cleanupUsersPending", []).append(username)
        for client in (admin, viewer, temporary):
            client.close()
        wire.close()
        (out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print("REPORT " + str(out.relative_to(ROOT) / "report.json"), flush=True)
    return 0 if report["status"] == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())

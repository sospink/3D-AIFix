import asyncio
import html
import os
import re
import socket

from aiohttp import ClientSession, DummyCookieJar, WSMsgType, web

from aifix_harness.console import ConsoleGateway
from aifix_harness.native import NativeConsole, native_environment
from aifix_harness.runner import retain_native_history


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def test_native_environment_drops_all_provider_and_business_credentials(tmp_path, monkeypatch):
    for name in ("DEEPSEEK_API_KEY", "AI_PROXY_API_KEY", "HARNESS_TOKEN", "WORKER_TOKEN",
                 "AWS_SECRET_ACCESS_KEY", "MYSQL_PASSWORD", "DSH_HOME", "NODE_OPTIONS"):
        monkeypatch.setenv(name, "must-not-inherit")
    env = native_environment(tmp_path, "internal-only")
    assert all(value != "must-not-inherit" for value in env.values())
    assert env["HOME"] == str(tmp_path)
    assert env["DSH_TELEMETRY_DISABLED"] == "1"


def test_history_retains_original_jsonl_only_without_rewriting(tmp_path):
    home = tmp_path / "task"
    source = home / "home/sessions/workspace/plan-task-unique"
    source.mkdir(parents=True)
    original = b'{"type":"real-original-runtime-event","value":-0.0}\n'
    (source / "session.v3.jsonl").write_bytes(original)
    (source / "credentials.json").write_text("do-not-copy")
    traces = tmp_path / "traces"
    retain_native_history(str(home), traces, "plan-task-unique")
    copied = list(traces.rglob("*"))
    assert [p.name for p in copied if p.is_file()] == ["session.v3.jsonl"]
    assert copied[-1].read_bytes() == original
    assert copied[-1].stat().st_mode & 0o777 == 0o600


def test_native_restart_releases_real_listener_and_entire_process_group(tmp_path, monkeypatch):
    monkeypatch.setenv("HARNESS_TRACE_ROOT", str(tmp_path / "traces"))

    async def scenario():
        native = NativeConsole(free_port())
        process_groups = []
        try:
            await native.start()
            process_groups.append(native.process.pid)
            # The watcher uses start() to replace an existing native process.
            await native.start()
            process_groups.append(native.process.pid)
            assert native.ready
            assert process_groups[0] != process_groups[1]
        finally:
            await native.stop()
        for group in process_groups:
            try:
                os.killpg(group, 0)
            except ProcessLookupError:
                continue
            raise AssertionError("Native process group survived restart/stop")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", native.port))

    asyncio.run(scenario())


def test_native_startup_cancellation_reaps_spawned_process_group(tmp_path, monkeypatch):
    monkeypatch.setenv("HARNESS_TRACE_ROOT", str(tmp_path / "traces"))

    async def scenario():
        native = NativeConsole(free_port())
        boot = asyncio.create_task(native.start())
        for _ in range(1000):
            if native.process is not None:
                break
            await asyncio.sleep(.005)
        assert native.process is not None
        group = native.process.pid
        boot.cancel()
        try:
            await boot
        except asyncio.CancelledError:
            pass
        assert native.process is None and native.home is None
        try:
            os.killpg(group, 0)
        except ProcessLookupError:
            return
        raise AssertionError("Cancelled startup left a native process group")

    asyncio.run(scenario())


def test_original_web_gateway_reads_assets_rpc_and_revokes_open_websocket(tmp_path, monkeypatch):
    """Real packaged original Web/JS/plugins/mux; only Java auth is a local fixture."""
    monkeypatch.setenv("HARNESS_TRACE_ROOT", str(tmp_path / "traces"))
    monkeypatch.setenv("HARNESS_PUBLIC_ORIGIN", "http://106.75.139.179:3000")

    async def scenario():
        auth = {"allowed": True, "role": "ADMIN", "cookies": []}

        async def authorize(request):
            auth["cookies"].append(request.headers.get("Cookie", ""))
            if not auth["allowed"]:
                raise web.HTTPUnauthorized()
            response = web.json_response({"data": {
                "role": auth["role"], "projectId": request.query["projectId"],
                "readOnly": True, "scope": "GLOBAL_ADMIN_DIAGNOSTICS",
            }})
            response.set_cookie("SESSION", "never-store-upstream-cookie")
            return response

        java = web.Application()
        java.router.add_get("/api/v1/agent/console/authorize", authorize)
        java_runner = web.AppRunner(java)
        await java_runner.setup()
        java_port, native_port, gateway_port = free_port(), free_port(), free_port()
        await web.TCPSite(java_runner, "127.0.0.1", java_port).start()
        native = NativeConsole(native_port)
        gateway_runner = None
        try:
            await native.start()
            async with (
                ClientSession(cookie_jar=DummyCookieJar(), auto_decompress=False) as gateway_http,
                ClientSession(cookie_jar=DummyCookieJar()) as http,
            ):
                gateway = ConsoleGateway(f"http://127.0.0.1:{java_port}", native, gateway_http)
                app = web.Application()
                app.router.add_route("*", "/harness-native/{tail:.*}", gateway.handle)
                gateway_runner = web.AppRunner(app)
                await gateway_runner.setup()
                await web.TCPSite(gateway_runner, "127.0.0.1", gateway_port).start()
                origin = f"http://127.0.0.1:{gateway_port}"
                entry = origin + "/harness-native/project-1/"
                headers = {"Host": "106.75.139.179:3000", "Cookie": "SESSION=user; private=excluded",
                           "Origin": "http://106.75.139.179:3000"}
                async with http.get(entry, headers={"Host": "localhost:3000"}) as response:
                    assert response.status == 401
                auth["role"] = "OPERATOR"
                async with http.get(entry, headers=headers) as response:
                    assert response.status == 403
                auth["role"] = "ADMIN"
                async with http.get(entry, headers=headers | {"Host": "evil.test:3000"}) as response:
                    assert response.status == 403
                async with http.get(entry, headers=headers | {"Origin": "https://other.test"}) as response:
                    assert response.status == 403
                async with http.get(entry + "?token=not-allowed", headers=headers) as response:
                    assert response.status == 400
                async with http.get(entry, headers=headers) as response:
                    index = await response.text()
                    assert response.status == 200
                    assert "__DSH_BOOT__" in index and '"owner":false' in index
                    assert "<title>RE:FORM Agent 运行台</title>" in index
                    assert "@reform/aifix-agent-brand" in index
                    assert "/brand/favicon.svg" in index
                    assert native.secret not in index
                    assert "set-cookie" not in response.headers
                # Preserve upstream's unusual plugins/??pkg combo query exactly.
                scripts = re.findall(r'<script[^>]*src="([^"]+)"', index)
                assert len(scripts) >= 2
                for script in scripts:
                    url = entry + html.unescape(script).removeprefix("./")
                    async with http.get(url, headers=headers) as response:
                        assert response.status == 200, (script, response.status)
                        assert len(await response.read()) > 100
                rpc = {
                    "type": "client-request", "rpcId": "read-1", "method": "session/list",
                    "payload": {"args": {"_request": {}}},
                }
                async with http.post(entry + "api/session/list", headers=headers,
                                     json=rpc) as response:
                    assert response.status == 200
                    assert (await response.json())["result"] == {"ok": True, "value": {"items": []}}
                for suffix in ("api/session/create", "api/session/prompt", "api/workspace/create", "api/settings/set",
                               "api/pluginManager/install", "upload"):
                    async with http.post(entry + suffix, headers=headers, json={}) as response:
                        assert response.status == 403
                # Direct native is not an alternate owner login.
                async with http.get(native.origin + "/") as response:
                    assert response.status == 401
                async with http.post(native.origin + "/api/workspace/create",
                                     headers=native.headers(), json={
                                         **rpc, "method": "workspace/create",
                                         "payload": {"args": {"request": {"path": "/tmp/never"}}},
                                     }) as response:
                    result = (await response.json())["result"]
                    assert result["error"]["code"] == "remote-access/denied"
                ws = await http.ws_connect(entry + "api/remote.mux", headers=headers)
                await ws.send_json({
                    "type": "open", "streamId": "readonly", "endpoint": "remoteAccess/follow",
                    "payload": {"args": {}},
                })
                frame = await ws.receive_json(timeout=5)
                assert frame["type"] == "item" and frame["value"]["owner"] is False
                # No new browser message needed: periodic auth closes existing streams.
                auth["allowed"] = False
                message = await ws.receive(timeout=7)
                assert message.type in (WSMsgType.CLOSE, WSMsgType.CLOSED)
                assert all(value == "SESSION=user" for value in auth["cookies"])
                assert len(gateway_http.cookie_jar) == 0
        finally:
            if gateway_runner:
                await gateway_runner.cleanup()
            await native.stop()
            await java_runner.cleanup()

    asyncio.run(scenario())

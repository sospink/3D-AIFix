"""Same-origin Java-session gateway to the original packaged Harness Web."""
from __future__ import annotations

import asyncio
from contextlib import suppress
import os
import re
from http.cookies import CookieError, SimpleCookie
from urllib.parse import urlsplit

from aiohttp import ClientError, ClientSession, ClientTimeout, DummyCookieJar, WSMsgType, web
from dotenv import load_dotenv
from yarl import URL

from .console_scope import Mount, binding, scope_identity
from .managed_settings import preset_mode
from .native import NativeConsole
from .console_origin import console_hosts, console_origins

MOUNT = re.compile(r"^/harness-native/([A-Za-z0-9_-]{1,64})(/.*)$")
SAFE_RESPONSE = frozenset((
    "content-type", "content-encoding", "etag", "last-modified",
))
READ_POST_PATHS = frozenset(
    "/api/" + action for action in (
        "session/list", "session/search", "session/page", "session/events",
        "session/state", "session/wait", "session/projections",
        "settings/describe",
    )
)


class ConsoleGateway:
    def __init__(self, java_url: str, native: NativeConsole, http: ClientSession, pool=None):
        parsed = urlsplit(java_url)
        if parsed.scheme != "http" or parsed.hostname not in ("127.0.0.1", "localhost"):
            raise ValueError("Console Java origin must be local HTTP")
        self.pool = pool
        self.java_url = java_url.rstrip("/")
        self.native = native
        self.http = http
        self.allowed_hosts = console_hosts()
        self.allowed_origins = console_origins()

    async def authorize(self, project: str, cookie: str) -> None:
        if not cookie or len(cookie) > 16384:
            raise web.HTTPUnauthorized()
        try:
            parsed = SimpleCookie()
            parsed.load(cookie)
            if "SESSION" not in parsed:
                raise web.HTTPUnauthorized()
            cookie = parsed["SESSION"].OutputString()
        except CookieError:
            raise web.HTTPUnauthorized() from None
        try:
            async with self.http.get(
                self.java_url + "/api/v1/agent/console/authorize",
                params={"projectId": project}, headers={"Cookie": cookie},
                allow_redirects=False, timeout=ClientTimeout(total=4),
            ) as response:
                if response.status != 200:
                    if response.status == 401:
                        raise web.HTTPUnauthorized()
                    if response.status in (403, 404):
                        raise web.HTTPForbidden()
                    raise web.HTTPServiceUnavailable()
                raw = await response.content.read(8193)
                if len(raw) > 8192:
                    raise web.HTTPServiceUnavailable()
                import json
                identity = json.loads(raw).get("data", {})
                if (identity.get("role") != "ADMIN" or identity.get("projectId") != project
                        or identity.get("readOnly") is not True
                        or identity.get("scope") != "GLOBAL_ADMIN_DIAGNOSTICS"):
                    raise web.HTTPForbidden()
        except (ClientError, TimeoutError, ValueError, TypeError, AttributeError):
            raise web.HTTPServiceUnavailable() from None

    async def health(self, _request):
        alive = self.native.process is not None and self.native.process.returncode is None
        return web.json_response({
            "ready": self.native.ready and alive,
            "profile": "reform-console", "nativeUi": True,
            "authentication": "java-session", "toolsRestricted": True,
        }, headers={"Cache-Control": "no-store"})

    async def handle(self, request: web.Request):
        matched = MOUNT.fullmatch(request.path)
        scope = Mount.parse(request.path)
        allowed_methods = ("GET", "HEAD", "POST", "PUT", "PATCH", "DELETE") if scope else ("GET", "HEAD", "POST")
        if not matched or request.method not in allowed_methods:
            raise web.HTTPNotFound()
        project, path = matched.groups()
        if scope:
            path = scope.path
        # Pairing remains owned by the platform. File management belongs to the
        # standalone administrator runtime and requires fresh Java authorization.
        if path.startswith("/connect") or (
                not (scope and scope.mode == "admin") and path.startswith(("/files", "/upload", "/export"))):
            raise web.HTTPForbidden()
        if ("token" in request.query or ".." in path or "\\" in path):
            raise web.HTTPBadRequest()
        host = request.host
        if host not in self.allowed_hosts:
            raise web.HTTPForbidden()
        origin = request.headers.get("Origin")
        if origin and (origin not in self.allowed_origins or urlsplit(origin).netloc != host):
            raise web.HTTPForbidden()
        cookie = request.headers.get("Cookie", "")
        runtime = self.native
        upgrade = request.headers.get("Upgrade", "").lower() == "websocket"
        async def reauthorize():
            await self.authorize(project, cookie)

        if scope:
            if not self.pool:
                raise web.HTTPServiceUnavailable()
            if (request.method not in ("GET", "HEAD") or upgrade) and not origin:
                raise web.HTTPForbidden()
            identity = await scope_identity(self.http, self.java_url, scope, cookie)
            if identity.get("presetMode", False) is not preset_mode():
                raise web.HTTPServiceUnavailable()
            can_send = scope.mode == "consult" or identity["canWrite"]
            if request.method not in ("GET", "HEAD") and scope.mode != "admin":
                if request.method != "POST" or not (path in READ_POST_PATHS or
                        path in ("/api/session/modelCatalog", "/api/remoteConnection/status") or
                        (can_send and path in ("/api/session/create", "/api/session/prompt", "/api/session/cancel", "/api/session/rename"))):
                    raise web.HTTPForbidden()
            runtime = await self.pool.get(identity, scope.mode)
            credentials = runtime.headers(identity, scope.mode)
            initial = binding(identity)

            async def reauthorize():
                current = await scope_identity(self.http, self.java_url, scope, cookie)
                if binding(current) != initial or current.get("presetMode", False) is not preset_mode():
                    raise web.HTTPForbidden()
                if preset_mode():
                    runtime.refresh_context(current)
                if hasattr(runtime, "touch"):
                    runtime.touch()
        else:
            await reauthorize()
            credentials = runtime.headers()
        if not runtime.ready:
            raise web.HTTPServiceUnavailable()
        # Browser cookies/Authorization never reach the native process.
        headers = credentials | {"Host": host}
        if origin:
            headers["Origin"] = origin
        if request.headers.get("Upgrade", "").lower() == "websocket":
            if path != "/api/remote.mux":
                raise web.HTTPForbidden()
            return await self.websocket(request, runtime, reauthorize, headers)
        if not scope and request.method == "POST" and path not in READ_POST_PATHS:
            raise web.HTTPForbidden()
        if request.content_type:
            headers["Content-Type"] = request.content_type
        try:
            data = await request.read()
            async with self.http.request(
                request.method,
                URL(runtime.origin + path + (
                    "?" + request.rel_url.raw_query_string if request.query_string else ""
                ), encoded=True),
                data=data, headers=headers,
                allow_redirects=False, timeout=ClientTimeout(total=30),
            ) as response:
                if 300 <= response.status < 400:
                    raise web.HTTPBadGateway()
                outgoing = web.StreamResponse(
                    status=response.status,
                    headers={name: value for name, value in response.headers.items()
                             if name.lower() in SAFE_RESPONSE},
                )
                outgoing.headers.update({
                    "Cache-Control": "no-store",
                    "X-Content-Type-Options": "nosniff",
                    "Content-Security-Policy": "frame-ancestors 'self'; object-src 'none'",
                    "Referrer-Policy": "no-referrer",
                })
                await outgoing.prepare(request)
                async for chunk in response.content.iter_chunked(65536):
                    await outgoing.write(chunk)
                await outgoing.write_eof()
                return outgoing
        except (ClientError, TimeoutError):
            raise web.HTTPBadGateway() from None

    async def websocket(self, request, runtime, reauthorize, headers):
        try:
            upstream = await self.http.ws_connect(
                runtime.origin + "/api/remote.mux", headers=headers,
                max_msg_size=2 * 1024 * 1024, autoclose=True, heartbeat=20,
            )
        except (ClientError, TimeoutError):
            raise web.HTTPBadGateway() from None
        downstream = web.WebSocketResponse(max_msg_size=2 * 1024 * 1024, heartbeat=20)
        await downstream.prepare(request)

        async def relay(source, destination, check=False):
            async for message in source:
                if check:
                    await reauthorize()
                if message.type == WSMsgType.TEXT:
                    await destination.send_str(message.data)
                elif message.type == WSMsgType.BINARY:
                    await destination.send_bytes(message.data)
                elif message.type in (WSMsgType.CLOSE, WSMsgType.CLOSED, WSMsgType.ERROR):
                    break

        async def recheck():
            while True:
                await asyncio.sleep(5)
                await reauthorize()
                if not runtime.ready:
                    return

        tasks = [
            asyncio.create_task(relay(downstream, upstream, True)),
            asyncio.create_task(relay(upstream, downstream)),
            asyncio.create_task(recheck()),
        ]
        try:
            await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            await upstream.close()
            await downstream.close(code=1008, message=b"Console authorization ended")
        return downstream


async def application():
    from .scoped_native import ScopedNativePool
    pool = ScopedNativePool()
    native = NativeConsole(int(os.environ.get("HARNESS_NATIVE_PORT", "3081")))
    http = ClientSession(auto_decompress=False, trust_env=False, cookie_jar=DummyCookieJar())
    gateway = ConsoleGateway(os.environ.get("HARNESS_API_URL", "http://127.0.0.1:8080"),
                             native, http, pool)
    app = web.Application(client_max_size=1024 * 1024)
    app.router.add_get("/_health", gateway.health)
    app.router.add_route("*", "/harness-native/{tail:.*}", gateway.handle)
    watcher = None

    async def start(_app):
        nonlocal watcher
        try:
            await native.start()
        except RuntimeError:
            # Health remains false, Java/UI expose unavailable without bypass.
            pass
        watcher = asyncio.create_task(native.watch())

    async def shutdown(_app):
        if watcher:
            watcher.cancel()
            with suppress(asyncio.CancelledError):
                await watcher
        await pool.close()
        await native.stop()

    async def cleanup(_app):
        await shutdown(_app)
        await http.close()

    app.on_startup.append(start)
    # Stop native streams before aiohttp waits for open browser requests.
    app.on_shutdown.append(shutdown)
    app.on_cleanup.append(cleanup)
    return app


def main():
    load_dotenv(os.environ.get("AIFIX_ENV_FILE", ".env.local"), override=False)
    web.run_app(application(), host="127.0.0.1",
                port=int(os.environ.get("HARNESS_CONSOLE_PORT", "8091")),
                access_log=None, print=None)


if __name__ == "__main__":
    main()

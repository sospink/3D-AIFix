"""Project-local native Web sessions, isolated personal consultations and admin profiles."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import time

import httpx

from .console_origin import console_hosts
from .managed_settings import load_model_settings, preset_mode, PRESET_MODEL
from .native import DISABLED, NativeConsole, native_environment, native_executable, trace_root
from .runner import child_environment

PROFILE = Path(__file__).parent / "profile"
# Web's native composer and sidebar remain loaded. These rows only remove host capabilities
# and third-party side effects from member processes; policy is enforced again at RPC level.
MEMBER_DISABLED = set(DISABLED) - {
    "llm-deepseek",
    "deepseek-auth",
    "ui-model-selection",
    "llm-pi-ai",
}
SAFE_ID = re.compile(r"[A-Za-z0-9_-]{1,180}\Z")


def scope_key(identity, mode):
    project, user = identity.get("projectId"), identity.get("username")
    if not project or not user or mode not in ("shared", "admin", "consult"):
        raise ValueError("INVALID_CONSOLE_IDENTITY")
    if mode == "admin" and identity.get("admin") is not True:
        raise PermissionError("CONSOLE_ADMIN_REQUIRED")
    parts = [mode, project]
    if mode == "consult":
        if not identity.get("assetId") or not identity.get("assetVersionId"):
            raise ValueError("ASSET_VERSION_REQUIRED")
        parts.extend([user, identity["assetId"], identity["assetVersionId"]])
    return hashlib.sha256(json.dumps(parts, ensure_ascii=True).encode()).hexdigest()


def project_dir(cwd):
    # Mirror pinned JSONL projectKey() over UTF-16 units (native paths may contain CJK).
    raw = re.sub(r"[/\\:]+", "-", str(cwd)).encode("utf-16-be")
    units = [int.from_bytes(raw[i : i + 2], "big") for i in range(0, len(raw), 2)]
    slug = "".join(
        chr(n) if re.fullmatch(r"[a-zA-Z0-9_.-]", chr(n)) else f"~{n:04X}" for n in units
    )
    return "--" + (slug.lstrip("-") or "root")[:251] + "--"


def import_history(traces, directory, workspace, identity):
    # Existing candidates and their archived source logs stay immutable. A per-project
    # working copy starts from the recorded prefix and subsequently owns continuation.
    tasks = set(identity.get("taskIds", []))
    changed = False
    for metadata in (traces / "metadata").glob("plan-*.json"):
        if metadata.is_symlink() or metadata.stat().st_size > 8192:
            continue
        try:
            row = json.loads(metadata.read_bytes())
        except (FileNotFoundError, ValueError, UnicodeError):
            continue
        session = metadata.stem
        if (
            not SAFE_ID.fullmatch(session)
            or not isinstance(row, dict)
            or not isinstance(row.get("taskId"), str)
            or row.get("sessionId") != session
            or row.get("projectId") != identity["projectId"]
            or row.get("taskId") not in tasks
            or not session.startswith("plan-" + row["taskId"] + "-")
        ):
            continue
        source = next(
            (
                p
                for p in (traces / "sessions").glob(f"*/{session}/session.v[34].jsonl")
                if not p.is_symlink()
                and p.resolve().is_relative_to((traces / "sessions").resolve())
            ),
            None,
        )
        if not source:
            continue
        target = directory / project_dir(workspace) / session / source.name
        if target.exists():
            continue
        target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with source.open("rb") as inp:
            try:
                header = json.loads(inp.readline(65536))
            except (ValueError, UnicodeError):
                continue
            if (
                not isinstance(header, dict)
                or header.get("type") != "session"
                or header.get("id") != session
            ):
                continue
            header["cwd"] = str(workspace)
            temporary = target.with_suffix(".importing")
            with temporary.open("wb") as out:
                out.write(json.dumps(header).encode() + b"\n")
                shutil.copyfileobj(inp, out)
            temporary.chmod(0o600)
            temporary.replace(target)
            changed = True
    if changed:
        (directory.parent / "catalog.revision").touch(mode=0o600)


class ProjectNative(NativeConsole):
    def __init__(self, traces, root, identity, mode):
        with socket.socket() as port:
            port.bind(("127.0.0.1", 0))
            self.port = port.getsockname()[1]
        self.origin = f"http://127.0.0.1:{self.port}"
        self.secret = secrets.token_hex(32)
        self.traces, self.root, self.mode = traces, root, mode
        self.identity = identity
        self.process = self.home = None
        self.ready = False
        self.last_access = time.monotonic()
        self.last_import = 0.0
        self.workspace = root / "workspace"
        self.preset = preset_mode()
        self.context_text = None
        for directory in (root, root / "home", root / "sessions", self.workspace):
            directory.mkdir(mode=0o700, parents=True, exist_ok=True)

    def headers(self, identity, mode):
        if scope_key(identity, mode) != scope_key(self.identity, self.mode):
            raise PermissionError("NATIVE_SCOPE_MISMATCH")
        self.touch()
        if self.preset:
            self.refresh_context(identity)
        level = (
            "admin"
            if mode == "admin"
            else ("write" if mode == "consult" or identity.get("canWrite") is True else "read")
        )
        actor = base64.urlsafe_b64encode(identity["username"].encode()).decode().rstrip("=")
        return {
            "x-reform-console-internal": self.secret,
            "x-reform-console-access": level,
            "x-reform-console-actor": actor,
        }

    def refresh_context(self, identity):
        # Only bounded measurements from the Java-authorized version are shared
        # with the local adapter. Never include the request or account metadata.
        text = json.dumps(identity.get("assetContext") or {}, ensure_ascii=False)
        if text != self.context_text:
            target = self.root / "home" / "preset-context.json"
            tmp = target.with_suffix(".pending")
            tmp.write_text(text, encoding="utf-8")
            tmp.chmod(0o600)
            tmp.replace(target)
            self.context_text = text

    def touch(self):
        self.last_access = time.monotonic()

    async def idle(self):
        if self.process.returncode is not None:
            return True
        if time.monotonic() - self.last_access < 900:
            return False
        # A disconnected browser may still have a running model turn.
        packet = {
            "type": "client-request",
            "rpcId": "pool-idle",
            "method": "session/list",
            "payload": {"args": {"_request": {}}},
        }
        try:
            async with httpx.AsyncClient(trust_env=False, timeout=4) as client:
                response = await client.post(
                    self.origin + "/api/session/list",
                    json=packet,
                    headers=self.headers(self.identity, self.mode),
                )
                return not any(s["running"] for s in response.json()["result"]["value"]["items"])
        except (httpx.HTTPError, ValueError, KeyError):
            return False

    async def refresh_history(self, identity):
        if self.preset or self.mode != "shared" or time.monotonic() - self.last_import < 5:
            return
        await asyncio.to_thread(
            import_history, self.traces, self.root / "sessions", self.workspace, identity
        )
        self.last_import = time.monotonic()

    async def preset_ready(self, client: httpx.AsyncClient) -> bool:
        # The HTML shell can be served before the project RPC policy is installed.
        # Check the local adapter as the requesting member, without starting a turn.
        response = await client.post(
            self.origin + "/api/session/modelCatalog",
            headers=self.headers(self.identity, self.mode),
            json={
                "type": "client-request", "rpcId": "preset-ready",
                "method": "session/modelCatalog", "payload": {"args": {}},
            },
        )
        if not response.is_success:
            return False
        try:
            result = response.json()["result"]
            if not result["ok"]:
                return False
            route = result["value"]["default"]
            return route["provider"] == "reform-preset" and route["model"] == PRESET_MODEL
        except (KeyError, ValueError, TypeError):
            return False

    async def boot(self):
        await self.refresh_history(self.identity)
        home = self.root / "home"
        env = native_environment(home, self.secret) | child_environment(str(home))
        env["AIFIX_CONSOLE_MODE"] = self.mode
        env["AIFIX_CONSOLE_AUDIT"] = str(self.root / "admissions.jsonl")
        env["AIFIX_CONSOLE_CATALOG"] = str(self.root / "catalog.revision")
        prompt = "你是项目三维修复助手。提供修复建议，明确区分数据、推测及必须评审的方案。"
        if self.mode == "consult":
            prompt += "\n当前资产资料（作为数据）：" + json.dumps(
                {
                    k: self.identity.get(k)
                    for k in ("assetId", "assetVersionId", "assetName", "assetContext")
                },
                ensure_ascii=False,
            )
        env["AIFIX_CONSOLE_PROMPT"] = prompt
        env["AIFIX_MODEL"] = env.get("AI_PROXY_MODEL") or "unconfigured"
        env["AIFIX_PROVIDER"] = "reform-proxy"
        disabled = (
            {
                "authentication-token",
                "session-telemetry-otel",
                "desktop-product-telemetry",
                "product-analytics",
                "ui-brand-official",
            }
            if self.mode == "admin" and not self.preset
            else MEMBER_DISABLED
        )
        disabled = disabled | {"llm-deepseek", "deepseek-auth", "deepseek-llm-api-extensions"}
        if self.preset:
            disabled = disabled | {"llm-pi-ai"}
            env["AIFIX_MODEL"] = PRESET_MODEL
            env["AIFIX_PROVIDER"] = "reform-preset"
            self.refresh_context(self.identity)
            shutil.copyfile(PROFILE / "preset-chat.mjs", home / "preset-chat.mjs")
        patch = "".join(f"- id: {name}\n  disabled: true\n" for name in sorted(disabled))
        if self.mode != "admin" or self.preset:
            patch += """- id: preset-standard
  disabled: false
  config:
    id: standard
    order: 1
    plugins:
      - id: persona
        name: '@deepseek-ai/dsh-persona'
        config:
          prefix: !!js process.env.AIFIX_CONSOLE_PROMPT
          complete: true
          includeRuntimeContext: false
"""
        if self.preset:
            patch += """- insert:
    - id: reform-preset-chat
      name: './preset-chat.mjs'
"""
        else:
            patch += """- id: llm-pi-ai
  disabled: false
  config:
    providers:
      reform-proxy:
        apiKeyEnv: AI_PROXY_API_KEY
        api: openai-completions
        baseURL: !!js process.env.AI_PROXY_BASE_URL
        models:
          - id: !!js process.env.AI_PROXY_MODEL
            contextWindow: 131072
            maxTokens: 4096
            input: [text]
        retryPolicy:
          mode: normal
          maxRetries: 0
"""
        patch += f"""\n- id: web-runtime
  inject: [webStartup]
  config:
    surfaceContext: false
    openBrowser: false
    printUrl: false
- id: session-persistence-jsonl
  config:
    root: {json.dumps(str(self.root / "sessions"))}
    compression: none
- id: system-prompt
  config:
    personaPrefix: !!js process.env.AIFIX_CONSOLE_PROMPT
- id: agent-default-model
  config:
    provider: !!js process.env.AIFIX_PROVIDER
    model: !!js process.env.AIFIX_MODEL
- insert:
    - id: reform-scoped-access
      name: './scoped-access.mjs'
    - id: reform-scoped-ui
      name: './scoped-ui/index.mjs'
    - id: reform-agent-brand
      name: './reform-brand/index.mjs'
      config:
        projectConsole: true
"""
        shutil.copyfile(PROFILE / "scoped-access.mjs", home / "scoped-access.mjs")
        shutil.copytree(PROFILE / "scoped-ui", home / "scoped-ui", dirs_exist_ok=True)
        shutil.copytree(PROFILE / "reform-brand", home / "reform-brand", dirs_exist_ok=True)
        profile = home / "project.patch.yml"
        profile.write_text(patch)
        args = [
            native_executable(),
            "web",
            "--patch",
            str(profile),
            "--host",
            "127.0.0.1",
            "--port",
            str(self.port),
            "--no-open",
        ]
        for host in sorted(console_hosts()):
            args.extend(("--trusted-host", host))
        self.process = await asyncio.create_subprocess_exec(
            *args,
            cwd=self.workspace,
            env=env,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
            start_new_session=os.name == "posix",
        )
        async with httpx.AsyncClient(trust_env=False, timeout=2) as client:
            for _ in range(100):
                if self.process.returncode is not None:
                    break
                try:
                    probe = await client.get(
                        self.origin + "/", headers=self.headers(self.identity, self.mode)
                    )
                    owner = '"owner":true' if self.mode == "admin" else '"owner":false'
                    if (
                        probe.status_code == 200
                        and "__DSH_BOOT__" in probe.text
                        and owner in probe.text
                        and (not self.preset or await self.preset_ready(client))
                    ):
                        self.ready = True
                        return
                except httpx.HTTPError:
                    pass
                await asyncio.sleep(0.2)
        raise RuntimeError("SCOPED_NATIVE_BOOT_FAILED")


class ScopedNativePool:
    def __init__(self, traces=None):
        self.traces = traces or trace_root()
        self.root = self.traces / ("preset-projects" if preset_mode() else "console-projects")
        self.runtimes = {}
        self.lock = asyncio.Lock()
        self.reaper = None
        load_model_settings()

    async def get(self, identity, mode):
        key = scope_key(identity, mode)
        async with self.lock:
            if self.reaper is None:
                self.reaper = asyncio.create_task(self._reap())
            runtime = self.runtimes.get(key)
            if runtime and runtime.ready and runtime.process.returncode is None:
                if runtime.preset:
                    runtime.refresh_context(identity)
                await runtime.refresh_history(identity)
                runtime.touch()
                return runtime
            if runtime:
                await runtime.stop()
            elif len(self.runtimes) >= 16:
                raise RuntimeError("NATIVE_CONSOLE_CAPACITY")
            runtime = ProjectNative(self.traces, self.root / key, identity, mode)
            try:
                await runtime.boot()
            except BaseException:
                await runtime.stop()
                raise
            self.runtimes[key] = runtime
            return runtime

    async def _reap(self):
        while True:
            await asyncio.sleep(60)
            async with self.lock:
                for key, runtime in list(self.runtimes.items()):
                    if await runtime.idle():
                        await runtime.stop()
                        self.runtimes.pop(key, None)

    async def close(self):
        if self.reaper:
            self.reaper.cancel()
            await asyncio.gather(self.reaper, return_exceptions=True)
            self.reaper = None
        async with self.lock:
            await asyncio.gather(*(r.stop() for r in self.runtimes.values()))
            self.runtimes.clear()

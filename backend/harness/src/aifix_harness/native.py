"""Packaged upstream Web, without credentials, host tools, or owner authentication."""
from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
import secrets
import signal
import shutil
import subprocess
import sys
import tempfile

import httpx
from .console_origin import console_hosts

# IDs from the pinned official 0.2.3a3 web/base/preset composition.
# Inactive rows cannot be activated by the read-only principal.
DISABLED = (
    "authentication-token", "tool-plugin-manager", "plugin-manager",
    "session-log-deepseek", "plugin-package-inventory-deepseek", "session-telemetry-otel",
    "desktop-product-telemetry", "product-analytics", "otel", "llm-deepseek",
    "llm-deepseek-account", "llm-pi-ai", "session-title-llm", "llm-retry",
    "deepseek-account", "deepseek-auth", "shell-env", "agent-instructions",
    "cordis-client-runner", "cordis-host-runner",
    "persistent-bash", "persistent-pwsh", "terminal-bash", "terminal-pwsh",
    "terminal-controller", "tool-bash", "tool-pwsh", "tool-fs", "tool-fs-search",
    "tool-jobs", "tool-skill", "skill-filesystem", "tool-agent-team",
    "tool-subagent", "tool-subagent-fork", "tool-subagent-control", "tool-workflow",
    "tool-session-control", "tool-web", "mcp-manager", "mcp-account",
    "workspace-files", "workspace-changes", "open-in-app",
    "ui-open-in-app", "ui-file-actions", "ui-sidebar-files", "ui-sidebar-terminal",
    "ui-sidebar-documentpreview", "ui-settings-account",
    "ui-settings-general", "ui-settings-models", "ui-settings-shell",
    "ui-settings-agent-loop", "ui-settings-subagent", "ui-settings-web-search",
    "ui-settings-session-log", "ui-plugin-manager", "ui-connector-account",
    "ui-account-notifications", "ui-attachment", "ui-message-feedback",
    "ui-model-selection", "ui-permission", "ui-agent-preset", "ui-approval",
    "ui-schedule", "ui-agent-team", "ui-subagent", "ui-skill", "ui-jobs",
    "ui-user-questions", "ui-commands", "ui-cordis",
    "ui-deliverables", "client-ui-action-cards", "client-ui-creation-recommendations",
    "client-ui-plugin-recommendations", "creation-recommendations", "plugin-recommendations",
    "message-feedback", "session-log-download", "plugin-inventory", "schedule",
    "office-kit", "workspace-dependencies", "skill-office", "entry-customization",
    "preset-standard", "preset-minimal", "preset-ptc", "preset-cordis",
    "ui-brand-official",
)


def trace_root() -> Path:
    root = Path(os.environ.get("HARNESS_TRACE_ROOT", ".local/harness-traces")).resolve()
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    (root / "sessions").mkdir(mode=0o700, exist_ok=True)
    (root / "workspace").mkdir(mode=0o700, exist_ok=True)
    return root


def native_environment(home: Path, secret: str) -> dict[str, str]:
    env = {name: os.environ[name] for name in ("PATH", "LANG", "LC_ALL", "TMPDIR", "SYSTEMROOT")
           if name in os.environ}
    env.update(
        HOME=str(home), DSH_HOME=str(home), NO_PROXY="*",
        DSH_TELEMETRY_MODE="DISABLED", DSH_TELEMETRY_DISABLED="1",
        DSH_PRIMARY_RUNTIME="",
        AIFIX_NATIVE_INTERNAL_SECRET=secret,
    )
    return env


def native_executable() -> str:
    return str(Path(sys.executable).parent / ("dsh.exe" if os.name == "nt" else "dsh"))


def stop_runtime(process, *, force=False):
    if os.name == "nt":
        # dsh is a launcher. Stop its runtime descendants, never unrelated processes.
        if process.returncode is None:
            subprocess.run(["taskkill", "/PID", str(process.pid), "/T", "/F"], check=False,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        os.killpg(process.pid, signal.SIGKILL if force else signal.SIGTERM)


def write_profile(home: Path, traces: Path) -> Path:
    # Private ephemeral viewer metadata is rebuilt on each start so upstream
    # workspace bootstrap discovers the original, newly retained session headers.
    plugin = Path(__file__).parent / "profile/console-viewer.mjs"
    shutil.copyfile(plugin, home / "console-viewer.mjs")
    shutil.copytree(plugin.parent / "reform-brand", home / "reform-brand")
    rows = "".join(f"- id: {name}\n  disabled: true\n" for name in DISABLED)
    rows += (
        "- id: session-persistence-jsonl\n  config:\n"
        f"    root: {json.dumps(str(traces / 'sessions'))}\n    compression: none\n"
        "- id: web-runtime\n  inject: [webStartup]\n  config:\n"
        "    surfaceContext: false\n    openBrowser: false\n    printUrl: false\n"
        "- id: session-controller\n  config:\n    nativeOpen: false\n"
        "- insert:\n    - id: reform-console-viewer\n"
        "      name: './console-viewer.mjs'\n"
        "    - id: reform-agent-brand\n"
        "      name: './reform-brand/index.mjs'\n"
        "      config:\n"
        f"        metadataRoot: {str(traces / 'metadata')!r}\n"
    )
    path = home / "console.patch.yml"
    path.write_text(rows)
    path.chmod(0o600)
    return path


class NativeConsole:
    def __init__(self, port: int = 3081):
        self.port = port
        self.origin = f"http://127.0.0.1:{port}"
        self.secret = secrets.token_hex(32)
        self.process: asyncio.subprocess.Process | None = None
        self.home: tempfile.TemporaryDirectory | None = None
        self.ready = False
        self.traces = trace_root()
        self.fingerprint = None
        self.lock = asyncio.Lock()

    def trace_fingerprint(self):
        return tuple(sorted(str(p.relative_to(self.traces)) for p in
                            (self.traces / "sessions").glob("*/*/session.v[34].jsonl")))

    async def start(self):
        async with self.lock:
            await self.stop()
            try:
                await self._boot()
            except BaseException:
                # Startup can be cancelled by gateway shutdown or the watcher.
                # Reap the native process even before its first health response.
                await self.stop()
                raise

    async def _boot(self):
        self.home = tempfile.TemporaryDirectory(prefix="reform-console-")
        home = Path(self.home.name)
        profile = write_profile(home, self.traces)
        executable = native_executable()
        args = [
            str(executable), "web", "--patch", str(profile), "--host", "127.0.0.1",
            "--port", str(self.port), "--no-open",
        ]
        for host in sorted(console_hosts()):
            args.extend(("--trusted-host", host))
        self.process = await asyncio.create_subprocess_exec(
            *args, cwd=self.traces / "workspace", env=native_environment(home, self.secret),
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL,
            start_new_session=os.name == "posix",
        )
        async with httpx.AsyncClient(trust_env=False, timeout=2) as client:
            for _ in range(100):
                if self.process.returncode is not None:
                    break
                try:
                    response = await client.get(self.origin + "/", headers=self.headers())
                    body = response.text
                    self.ready = (
                        response.status_code == 200 and "__DSH_BOOT__" in body
                        and "__DSH_REMOTE_ACCESS__" in body and '"owner":false' in body
                        and "session/prompt" not in body
                    )
                    if self.ready:
                        self.fingerprint = self.trace_fingerprint()
                        return
                except httpx.HTTPError:
                    pass
                await asyncio.sleep(.2)
        raise RuntimeError("NATIVE_READ_ONLY_BOOT_FAILED")

    def headers(self):
        return {"x-reform-console-internal": self.secret}

    async def stop(self):
        self.ready = False
        process, self.process = self.process, None
        if process:
            try:
                # dsh is a Python launcher with native descendants. Killing only
                # that wrapper can leave the actual listener orphaned.
                try:
                    stop_runtime(process)
                except ProcessLookupError:
                    pass
                try:
                    await asyncio.wait_for(process.wait(), 3)
                except TimeoutError:
                    pass
            finally:
                # Also reap descendants if the launcher exited before them, and
                # during cancellation of gateway/watch startup or shutdown.
                try:
                    stop_runtime(process, force=True)
                except ProcessLookupError:
                    pass
                if self.home:
                    self.home.cleanup()
                    self.home = None
            if process.returncode is None:
                await asyncio.wait_for(process.wait(), 3)
        elif self.home:
            self.home.cleanup()
            self.home = None

    async def watch(self):
        while True:
            await asyncio.sleep(3)
            if (self.process is None or self.process.returncode is not None
                    or self.trace_fingerprint() != self.fingerprint):
                try:
                    await self.start()
                except RuntimeError:
                    await asyncio.sleep(5)

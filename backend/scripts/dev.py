#!/usr/bin/env python3
"""Load private local configuration without shell evaluation or printing credentials."""
import json
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]


def environment(home=ROOT):
    result = os.environ.copy()
    private = home / ".env.local"
    if private.exists():
        for line in private.read_text(encoding="utf-8-sig").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            name, value = line.split("=", 1)
            value = value.strip()
            if value.startswith('"'):
                value = json.loads(value)
            elif value.startswith("'") and value.endswith("'"):
                value = value[1:-1]
            result.setdefault(name.strip(), value)
    result.setdefault("AIFIX_SETTINGS_DIR", str(home / ".local" / "service-settings"))
    # Existing private configurations may pin an old interpreter. Do not replace custom paths.
    if home == ROOT:
        for key, old, new in (
            ("WORKER_PYTHON", "services/worker", "ai/worker"),
            ("HARNESS_PYTHON", "services/harness", "backend/harness"),
            ("CAPTURE_PYTHON", "services/capture", "backend/capture"),
        ):
            if result.get(key) and (ROOT / result[key]).absolute() == ROOT / old / ".venv/bin/python":
                result[key] = str(ROOT / new / ".venv/bin/python")
    if result.get("AIFIX_PRESET_MODE", "").strip().lower() == "true":
        # AI credentials must not be inherited by the Java app, runner, or geometry workers.
        for name in tuple(result):
            if name.startswith(("AI_PROXY_", "DEEPSEEK_", "EXHIBIT_TOKENHUB_", "EXHIBIT_COS_",
                                "TOKENHUB_", "OPENAI_API_")):
                result.pop(name)
        result.update(HARNESS_ENABLED="true", HARNESS_WEB_ENABLED="true")
        result["AIFIX_PRESET_ASSEMBLY_PATH"] = str(
            home / result.get("AIFIX_PRESET_ASSEMBLY_PATH", ".local/presets/mesh1221/assembly.glb")
        )
    result["AIFIX_ENV_FILE"] = str(private)
    return result


def main():
    target = sys.argv[1] if len(sys.argv) > 1 else ""
    env = environment()
    if target == "api":
        folder = ROOT / "backend/api"
        os.chdir(folder)
        if os.name == "nt":
            import subprocess
            sys.exit(subprocess.call([str(folder / "mvnw.cmd"), "-q", "spring-boot:run"], env=env))
        os.execvpe(str(folder / "mvnw"), [str(folder / "mvnw"), "-q", "spring-boot:run"], env)
    elif target in ("worker", "harness", "harness-web"):
        service = "harness" if target == "harness-web" else target
        module = "aifix_harness.console" if target == "harness-web" else f"aifix_{target}"
        seat = "ai" if target == "worker" else "backend"
        python = ROOT / seat / service / ".venv/bin/python"
        if env.get("AIFIX_PRESET_MODE", "").strip().lower() == "true":
            from station import service_env
            env = service_env(env, service)
        os.chdir(ROOT)
        os.execve(str(python), [str(python), "-m", module, *sys.argv[2:]], env)
    else:
        raise SystemExit("Usage: python3 backend/scripts/dev.py api|worker|harness|harness-web [--once]")


if __name__ == "__main__":
    main()

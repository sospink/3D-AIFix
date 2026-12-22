#!/usr/bin/env python3
"""Load private local configuration without shell evaluation or printing credentials."""
import json
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]


def environment():
    result = os.environ.copy()
    private = ROOT / ".env.local"
    if private.exists():
        for line in private.read_text().splitlines():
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
    result.setdefault("AIFIX_SETTINGS_DIR", str(ROOT / ".local" / "service-settings"))
    if result.get("AIFIX_PRESET_MODE", "").strip().lower() == "true":
        # AI credentials must not be inherited by the Java app, runner, or geometry workers.
        for name in tuple(result):
            if name.startswith(("AI_PROXY_", "DEEPSEEK_", "EXHIBIT_TOKENHUB_", "EXHIBIT_COS_",
                                "TOKENHUB_", "OPENAI_API_")):
                result.pop(name)
        result.update(HARNESS_ENABLED="true", HARNESS_WEB_ENABLED="true")
        result["AIFIX_PRESET_ASSEMBLY_PATH"] = str(
            ROOT / result.get("AIFIX_PRESET_ASSEMBLY_PATH", ".local/presets/mesh1221/assembly.glb")
        )
    result["AIFIX_ENV_FILE"] = str(private)
    return result


def main():
    target = sys.argv[1] if len(sys.argv) > 1 else ""
    env = environment()
    if target == "api":
        folder = ROOT / "services/api"
        os.chdir(folder)
        os.execvpe(str(folder / "mvnw"), [str(folder / "mvnw"), "-q", "spring-boot:run"], env)
    elif target in ("worker", "harness", "harness-web"):
        service = "harness" if target == "harness-web" else target
        module = "aifix_harness.console" if target == "harness-web" else f"aifix_{target}"
        python = ROOT / f"services/{service}/.venv/bin/python"
        os.chdir(ROOT)
        os.execve(str(python), [str(python), "-m", module, *sys.argv[2:]], env)
    else:
        raise SystemExit("Usage: python3 scripts/dev.py api|worker|harness|harness-web [--once]")


if __name__ == "__main__":
    main()

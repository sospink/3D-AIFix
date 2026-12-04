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
    result["AIFIX_ENV_FILE"] = str(private)
    return result


def main():
    target = sys.argv[1] if len(sys.argv) > 1 else ""
    env = environment()
    if target == "api":
        folder = ROOT / "services/api"
        os.chdir(folder)
        os.execvpe(str(folder / "mvnw"), [str(folder / "mvnw"), "-q", "spring-boot:run"], env)
    elif target in ("worker", "harness"):
        python = ROOT / f"services/{target}/.venv/bin/python"
        os.chdir(ROOT)
        os.execve(str(python), [str(python), "-m", f"aifix_{target}", *sys.argv[2:]], env)
    else:
        raise SystemExit("Usage: python3 scripts/dev.py api|worker|harness [--once]")


if __name__ == "__main__":
    main()

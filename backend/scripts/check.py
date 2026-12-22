#!/usr/bin/env python3
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
commands = [(["pnpm", "lint"], root), (["pnpm", "test"], root),
            (["pnpm", "build"], root), (["./mvnw", "test"], root / "backend/api"),
            ([str(root / "ai/worker/.venv/bin/python"), "-m", "pytest"], root / "ai/worker"),
            ([str(root / "backend/capture/.venv/bin/python"), "-m", "pytest"], root / "backend/capture"),
            ([str(root / ".local/ops-venv/bin/python"), "-m", "pytest"], root / "backend/scripts/ops"),
            ([str(root / "backend/harness/.venv/bin/python"), "-m", "pytest"], root / "backend/harness"),
            (["node", "--test", "backend/harness/tests/tools.test.mjs",
              "backend/harness/tests/branding.test.mjs"], root)]
for command, folder in commands:
    print("Checking: " + " ".join(command), flush=True)
    result = subprocess.run(command, cwd=folder)
    if result.returncode:
        sys.exit(result.returncode)
print("All framework checks passed")

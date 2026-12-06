#!/usr/bin/env python3
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
commands = [(["pnpm", "lint"], root), (["pnpm", "test"], root),
            (["pnpm", "build"], root), (["./mvnw", "test"], root / "services/api"),
            ([str(root / "services/worker/.venv/bin/python"), "-m", "pytest"], root / "services/worker"),
            ([str(root / "services/capture/.venv/bin/python"), "-m", "pytest"], root / "services/capture"),
            ([str(root / ".local/ops-venv/bin/python"), "-m", "pytest"], root / "scripts/ops"),
            ([str(root / "services/harness/.venv/bin/python"), "-m", "pytest"], root / "services/harness"),
            (["node", "--test", "services/harness/tests/tools.test.mjs",
              "services/harness/tests/branding.test.mjs"], root)]
for command, folder in commands:
    print("Checking: " + " ".join(command), flush=True)
    result = subprocess.run(command, cwd=folder)
    if result.returncode:
        sys.exit(result.returncode)
print("All framework checks passed")

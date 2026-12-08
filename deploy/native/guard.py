#!/usr/bin/env python3
"""Read-only idle gate for this project's native deployment."""
from pathlib import Path
import sys

from dotenv import load_dotenv

load_dotenv("/opt/reform-aifix/shared/.env.local", override=False)
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts/ops"))
import backup  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

from dev import environment

connection = backup.database_connection(environment())
try:
    backup.assert_idle(connection)
finally:
    connection.close()
print("No active project tasks")

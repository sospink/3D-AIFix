"""Small diagnostic labels beside immutable native logs; never business state."""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import uuid

SESSION_ID = re.compile(r"^[A-Za-z0-9_-]{1,180}$")
LABEL_FIELDS = {"projectId": 64, "assetVersionId": 100, "planId": 64,
                "projectName": 120, "assetName": 160}


def write_history_metadata(traces: Path, session_id: str, payload: dict,
                           task_id: str | None, metrics: dict | None, completed: bool):
    if not SESSION_ID.fullmatch(session_id):
        raise ValueError("INVALID_HISTORY_METADATA_ID")
    # Only real recorded sessions can acquire presentation labels.
    if not any((traces / "sessions").glob(f"*/{session_id}/session.v[34].jsonl")):
        return
    labels = {}
    for key, limit in LABEL_FIELDS.items():
        value = payload.get(key)
        if isinstance(value, str):
            labels[key] = " ".join(value.split())[:limit]
    document = {
        "schemaVersion": 1, "sessionId": session_id, "taskId": str(task_id or "")[:64],
        **labels, "status": "COMPLETED" if completed else "INCOMPLETE",
        "source": "JAVA_TASK_SNAPSHOT",
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }
    if isinstance(metrics, dict) and len(json.dumps(metrics).encode()) < 4096:
        # Diagnostics from the bounded runner, never arbitrary provider content.
        document["planningMetrics"] = {key: metrics[key] for key in (
            "policy", "initialPromptBytes", "repeatedContextBaselineBytes",
            "toolContextBytes", "observedResponseCount", "providerReportedUsage", "costEvaluated")
            if key in metrics}
    root = traces / "metadata"
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    if root.is_symlink():
        raise ValueError("INVALID_HISTORY_METADATA_DIRECTORY")
    temporary = root / (".pending-" + uuid.uuid4().hex)
    descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(descriptor, "w") as stream:
            json.dump(document, stream, ensure_ascii=False)
        temporary.replace(root / (session_id + ".json"))
    finally:
        temporary.unlink(missing_ok=True)

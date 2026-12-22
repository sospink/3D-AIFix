#!/usr/bin/env python3
"""Attach business labels to genuine retained traces using existing Java records.

Only diagnostic sidecars are written; no JSONL, task, asset or archive is changed.
"""
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from acceptance import Session  # noqa: E402
from dev import environment  # noqa: E402
from aifix_harness.history_metadata import write_history_metadata  # noqa: E402


def main():
    env = environment()
    session = Session(env.get("WORKER_API_URL", "http://127.0.0.1:8080") + "/api/v1")
    session.login(env["APP_ADMIN_USERNAME"], env["APP_ADMIN_PASSWORD"])
    evidence = json.loads((ROOT / ".run/presentation-workflow/report.json").read_text())
    traces = Path(env.get("HARNESS_TRACE_ROOT", str(ROOT / ".local/harness-traces")))
    if not traces.is_absolute():
        traces = ROOT / traces
    project = session.request("/projects/" + evidence["projectId"])
    count = 0
    for case in evidence["cases"].values():
        asset = session.request("/assets/" + case["assetId"])
        plan = session.request("/plans/" + case["planId"])
        task = session.request("/jobs/" + plan["taskId"])
        labels = {"projectId": project["id"], "projectName": project["name"],
                  "assetName": asset["name"], "assetVersionId": plan["assetVersionId"],
                  "planId": plan["id"]}
        for path in (traces / "sessions").glob("*/plan-" + task["id"] + "-*/session.v[34].jsonl"):
            write_history_metadata(traces, path.parent.name, labels, task["id"], None,
                                   task["status"] == "COMPLETED")
            count += 1
    print(json.dumps({"labeledExistingSessions": count, "nativeLogsRewritten": False}))


if __name__ == "__main__":
    main()

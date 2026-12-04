#!/usr/bin/env python3
"""Explicit paid integration check; uses synthetic summaries, no customer model files."""
import json
import subprocess
import time
import smoke
from dev import ROOT


def main():
    smoke.csrf = smoke.request("/api/v1/auth/csrf")
    smoke.request("/api/v1/auth/login", {
        "username": smoke.env["APP_ADMIN_USERNAME"],
        "password": smoke.env["APP_ADMIN_PASSWORD"],
    }, form=True)
    smoke.csrf = smoke.request("/api/v1/auth/csrf")
    project = next((p for p in smoke.request("/api/v1/projects")
                    if p["name"] == "Harness集成验证"), None)
    if project is None:
        project = smoke.request("/api/v1/projects", {
            "name": "Harness集成验证", "description": "真实模型调用，合成摘要；不是扫描或修复结果",
        })
    job = smoke.request("/api/v1/agent/plans", {
        "projectId": project["id"], "assetVersionId": "synthetic-holder-v2",
        "goal": "规划侧壁补全，保护开口和底座；证据不足时人工确认",
        "analysisSummary": "合成测试描述，非真实扫描分析：一个圆柱形笔筒的侧壁有局部缺损，尚无实际网格、测量或完整参考。",
    })
    subprocess.run([str(ROOT / "services/harness/.venv/bin/python"),
                    "-m", "aifix_harness", "--once"],
                   cwd=ROOT, env=smoke.env, check=True, timeout=150)
    for _ in range(10):
        result = smoke.request("/api/v1/jobs/" + job["id"])
        if result["status"] in ("COMPLETED", "FAILED", "CANCELLED"):
            break
        time.sleep(.5)
    assert result["status"] == "COMPLETED", result["status"]
    plan = json.loads(result["result_json"])
    assert plan["draft"]["assetVersionId"] == "synthetic-holder-v2"
    assert plan["draft"]["requiresHumanConfirmation"] is True
    summary = {
        "taskId": job["id"], "status": result["status"], "model": plan["model"],
        "harnessVersion": plan["harnessVersion"], "draftStatus": plan["status"],
        "strategy": plan["draft"]["strategy"], "toolNames": plan["observedToolNames"],
        "evidenceSource": plan["evidenceSource"], "realMeshRepairExecuted": False,
    }
    output = ROOT / ".run/harness-smoke-result.json"
    output.write_text(json.dumps(summary, ensure_ascii=False, indent=2))
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Admin monitor checks against actual local services; no AI/repair/chain calls."""
import json
from pathlib import Path
import secrets
import sys
import uuid

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from acceptance import Session
from dev import environment


def main():
    env = environment()
    base = env.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    admin = Session(base)
    admin.login(env["APP_ADMIN_USERNAME"], env["APP_ADMIN_PASSWORD"])
    report = {"status": "RUNNING", "checks": [], "cleanup": False}
    name = "qa_monitor_" + uuid.uuid4().hex[:10]
    created = False
    try:
        Session(base).request("/system/admin/overview", expected=(401,))
        report["checks"].append("anonymous denied")
        value = admin.request("/system/admin/overview")
        assert value["scope"] == "API_HOST" and len(value["series"]) == 7
        assert value["metrics"]["executionNodes"] >= 1
        assert value["recentSeries"], "Wait for the first actual minute observation"
        assert all(p["samples"] == 1 for p in value["recentSeries"])
        times = [p["date"] for p in value["recentSeries"]]
        assert times == sorted(times) and len(times) <= 60
        assert any(p["samples"] > 0 for p in value["series"])
        assert all(p["cpuPercent"] is None and p["apiRequests"] is None
                   for p in value["series"] if p["samples"] == 0)
        report["checks"].append("persisted chronological minute samples and null daily history")
        memory = value["jvmMemory"]
        assert memory["scope"] == "API_JVM"
        assert 0 <= memory["heapUsedBytes"] <= memory["heapCommittedBytes"]
        assert memory["heapMaxBytes"] is None or memory["heapCommittedBytes"] <= memory["heapMaxBytes"]
        assert memory["nonHeapUsedBytes"] >= 0
        report["checks"].append("current API JVM memory is separate from host sampling")
        assert len(admin.request("/system/admin/overview?days=30")["series"]) == 30
        for invalid in ("0", "365", "invalid"):
            admin.request("/system/admin/overview?days=" + invalid, expected=(400,))
        report["checks"].append("7/30 day range and invalid input")
        body = json.dumps(value)
        for key in ("AI_PROXY_API_KEY", "DEEPSEEK_API_KEY", "WORKER_TOKEN", "HARNESS_TOKEN"):
            secret = env.get(key, "")
            assert not secret or secret not in body, "Credential appeared in response"
        report["checks"].append("no configured service credentials in response")
        password = secrets.token_urlsafe(24)
        admin.request("/users", "POST", {
            "username": name, "displayName": "监控权限验证", "role": "MEMBER", "password": password,
        }, expected=(201,))
        created = True
        member = Session(base)
        member.login(name, password)
        member.request("/system/admin/overview", expected=(403,))
        admin.request("/users/" + name, "PATCH", {"enabled": False})
        member.request("/system/admin/overview", expected=(401,))
        report["checks"].append("member denied and disabled session invalidated")
        report.update(status="PASS", sampleCount=len(value["recentSeries"]),
                      firstSampleAt=value["firstSampleAt"], lastSampleAt=value["lastSampleAt"])
    finally:
        if created:
            admin.request("/users/" + name, "DELETE", expected=(204,))
        report["cleanup"] = True
        (ROOT / ".run/admin-overview-real-api.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2))
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Real MySQL personnel/RBAC checks; only creates and cleans isolated QA identities.

No model invocation, geometry repair, archive mutation, or blockchain transaction.
Fixture credentials stay in memory and are never printed or included in the report.
"""
import json
from pathlib import Path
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
    suffix = uuid.uuid4().hex[:10]
    owner_name = "qa_people_owner_" + suffix
    member_name = "qa_people_member_" + suffix
    rollback_name = "qa_people_rollback_" + suffix
    password = "123456"  # Explicit QA boundary: six digits must be accepted.
    accounts = []
    projects = []
    checks = []
    report = {"status": "RUNNING", "checks": checks, "cleanup": False}
    output = ROOT / ".run/personnel-api-report.json"

    def grant(project, role):
        return {"projectId": project, "role": role}

    def create(name, assignments):
        return {"username": name, "displayName": "人员权限验证", "password": password,
                "role": "MEMBER", "enabled": True, "assignments": assignments}

    try:
        admin.request("/personnel", "POST", create(owner_name, []), expected=(201,))
        accounts.append(owner_name)
        owner = Session(base)
        owner.login(owner_name, password)
        p1 = owner.request("/projects", "POST", {"name": "人员权限验证 A " + suffix, "description": "Isolated IAM QA; no assets"}, expected=(201,))["id"]
        projects.append(p1)
        p2 = admin.request("/projects", "POST", {"name": "人员权限验证 B " + suffix, "description": "Isolated IAM QA; no assets"}, expected=(201,))["id"]
        projects.append(p2)
        admin.request("/personnel", "POST", create(member_name, [grant(p1, "EDITOR"), grant(p2, "REVIEWER")]), expected=(201,))
        accounts.append(member_name)
        person = admin.request("/personnel?q=" + member_name)["items"][0]
        assert len(person["assignments"]) == 2
        checks.append("atomic multi-project provisioning")

        filtered = admin.request(f"/personnel?projectId={p2}&role=REVIEWER&q={member_name}")
        assert filtered["total"] == 1
        assert admin.request("/personnel?q=" + member_name + "&enabled=false")["total"] == 0
        checks.append("server-side project, role and status filters")

        scoped = owner.request(f"/personnel?projectId={p1}&q={member_name}")["items"][0]
        assert scoped["role"] is None and len(scoped["assignments"]) == 1
        owner.request("/personnel", expected=(403,))
        owner.request(f"/personnel?projectId={p2}", expected=(404,))
        owner.request("/personnel", "POST", create("qa_denied_" + suffix, []), expected=(403,))
        checks.append("owner read boundary and account-creation denial")

        initial = [grant(p1, "EDITOR"), grant(p2, "REVIEWER")]
        desired = [grant(p1, "VIEWER"), grant(p2, "REVIEWER")]
        admin.request(f"/personnel/{member_name}/projects", "PUT", {"base": initial, "assignments": desired}, expected=(204,))
        admin.request(f"/personnel/{member_name}/projects", "PUT", {"base": initial, "assignments": desired}, expected=(409,))
        checks.append("optimistic grant conflict preserves newer roles")

        member = Session(base)
        member.login(member_name, password)
        member.request(f"/personnel/{member_name}/projects", "PUT", {"projectId": p1, "base": [grant(p1, "VIEWER")], "assignments": [grant(p1, "EDITOR")]}, expected=(403,))
        owner.request(f"/personnel/{member_name}/projects", "PUT", {"projectId": p1, "base": [grant(p1, "VIEWER")], "assignments": [grant(p2, "EDITOR")]}, expected=(403,))
        owner.request(f"/personnel/{owner_name}/projects", "PUT", {"projectId": p1, "base": [grant(p1, "OWNER")], "assignments": []}, expected=(409,))
        checks.append("viewer writes, cross-project injection and owner removal denied")

        admin.request("/personnel", "POST", create(rollback_name, [grant(p1, "EDITOR"), grant("missing-" + suffix, "VIEWER")]), expected=(404,))
        assert admin.request("/personnel?q=" + rollback_name)["total"] == 0
        admin.request("/personnel", "POST", create(member_name, [grant(p1, "EDITOR")]), expected=(409,))
        checks.append("invalid and duplicate provision leaves no partial authorization")

        owner.request(f"/personnel/{member_name}/projects", "PUT", {"projectId": p1, "base": [grant(p1, "VIEWER")], "assignments": []}, expected=(204,))
        member.request(f"/personnel?projectId={p1}", expected=(404,))
        assert admin.request(f"/personnel?q={member_name}")["items"][0]["assignments"][0]["projectId"] == p2
        checks.append("project removal revokes access without changing other project")

        admin.request(f"/users/{member_name}/reset-password", "POST", {"password": "654321"}, expected=(204,))
        changed = Session(base)
        changed.login(member_name, "654321")
        changed.request("/auth/password", "POST", {"currentPassword": "654321", "newPassword": "987654"}, expected=(204,))
        renewed = Session(base)
        renewed.login(member_name, "987654")
        checks.append("six-digit create, reset and self-service password change")
        admin.request(f"/users/{member_name}", "PATCH", {"enabled": False})
        member.request("/auth/session", expected=(200, 401))
        owner.request(f"/personnel/{member_name}/projects", "PUT", {"projectId": p1, "base": [], "assignments": [grant(p1, "EDITOR")]}, expected=(400,))
        checks.append("disabled account cannot gain new project grants")
        report["status"] = "PASS"
    except Exception as error:
        report["status"] = "FAIL"
        report["errorType"] = type(error).__name__
        raise
    finally:
        try:
            for project in reversed(projects):
                admin.request(f"/projects/{project}", "DELETE", expected=(204,))
            for name in reversed(accounts):
                admin.request(f"/users/{name}", "DELETE", expected=(204,))
            report["cleanup"] = True
        finally:
            output.parent.mkdir(parents=True, exist_ok=True)
            output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
            print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Independent live negative acceptance. Uses its own users/project; no model calls."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import secrets
import struct
import sys
import time
import uuid

import httpx

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from dev import environment  # noqa: E402


class Failure(AssertionError):
    pass


class Client:
    def __init__(self, base: str):
        self.base = base.rstrip("/")
        self.http = httpx.Client(base_url=self.base, timeout=30, trust_env=False)

    def call(self, method: str, path: str, expected=(200,), *, json_body=None,
             data=None, files=None, csrf=True):
        headers = {}
        if csrf and method not in ("GET", "HEAD"):
            token = self.call("GET", "/auth/csrf").json()["data"]
            headers[token["headerName"]] = token["token"]
        response = self.http.request(method, path, json=json_body, data=data, files=files,
                                     headers=headers)
        if response.status_code not in expected:
            raise Failure(f"{method} {path}: HTTP {response.status_code}, expected {expected}")
        return response

    def login(self, username: str, password: str):
        self.http.cookies.clear()
        self.call("POST", "/auth/login", data={"username": username, "password": password})
        return self.call("GET", "/auth/session").json()["data"]

    def close(self):
        self.http.close()


def decoded(response):
    return response.json()["data"]


def ensure(value: bool, message: str):
    if not value:
        raise Failure(message)


def malicious_external_glb():
    raw = json.dumps({
        "asset": {"version": "2.0"},
        "buffers": [{"uri": "file:///definitely-not-a-real-aifix-file", "byteLength": 12}],
    }).encode()
    raw += b" " * (-len(raw) % 4)
    return struct.pack("<IIIII", 0x46546C67, 2, 20 + len(raw), len(raw), 0x4E4F534A) + raw


def main():
    config = environment()
    base = config.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    run_id = uuid.uuid4().hex[:10]
    prefix = "qa_" + run_id
    clients = []
    report = {
        "runId": run_id, "source": "INDEPENDENT_REAL_API", "checks": [],
        "modelCallsMade": False, "status": "RUNNING",
    }
    out = ROOT / ".run/integration-negative" / run_id
    out.mkdir(parents=True, exist_ok=True)

    def client():
        result = Client(base)
        clients.append(result)
        return result

    def passed(name):
        report["checks"].append({"name": name, "status": "PASS"})
        print("PASS " + name, flush=True)

    try:
        anonymous = client()
        anonymous.call("GET", "/projects", expected=(401,))
        anonymous.call("GET", "/users", expected=(401,))
        anonymous.call("POST", "/projects", expected=(403,),
                       json_body={"name": "must not exist"}, csrf=False)
        passed("anonymous_access_and_missing_csrf_rejected")

        admin = client()
        session = admin.login(config["APP_ADMIN_USERNAME"], config["APP_ADMIN_PASSWORD"])
        ensure(session["role"] == "ADMIN", "Configured administrator has no ADMIN role")
        admin_name = session["username"]
        for body in ({"enabled": False}, {"role": "MEMBER"}):
            admin.call("PATCH", "/users/" + admin_name, expected=(400, 409), json_body=body)
        admin.call("DELETE", "/users/" + admin_name, expected=(409,))
        ensure(decoded(admin.call("GET", "/auth/session"))["role"] == "ADMIN",
               "Rejected self-lock request changed administrator role")
        passed("administrator_self_lock_and_delete_rejected")

        people = {}
        for label in ("creator", "reviewer", "viewer", "outsider", "temporary"):
            username = prefix + "_" + label
            password = "Q9!" + secrets.token_urlsafe(20)
            admin.call("POST", "/users", expected=(201,), json_body={
                "username": username, "displayName": "独立验收 " + label,
                "password": password, "role": "MEMBER",
            })
            person = client()
            person.login(username, password)
            people[label] = {"username": username, "password": password, "client": person}
        creator = people["creator"]["client"]
        reviewer = people["reviewer"]["client"]
        viewer = people["viewer"]["client"]
        outsider = people["outsider"]["client"]
        creator.call("GET", "/users", expected=(403,))
        duplicate = people["creator"]
        admin.call("POST", "/users", expected=(409,), json_body={
            "username": duplicate["username"], "displayName": "duplicate",
            "password": duplicate["password"], "role": "MEMBER",
        })
        admin.call("POST", "/users", expected=(400,), json_body={
            "username": prefix + "_weak", "displayName": "weak",
            "password": "short", "role": "MEMBER",
        })
        listing = decoded(admin.call("GET", "/users", expected=(200,)))["items"]
        ensure(all(not any("password" in key.lower() for key in item) for item in listing),
               "User response contains password material")
        passed("user_admin_boundary_duplicate_and_password_validation")

        rate_client = client()
        invalid_login = {"username": prefix + "_rate", "password": "not-a-valid-password"}
        for _ in range(5):
            response = rate_client.call("POST", "/auth/login", expected=(401,),
                                        data=invalid_login)
            ensure(response.json()["error"]["code"] == "INVALID_CREDENTIALS",
                   "Login failure reveals unexpected identity details")
        response = rate_client.call("POST", "/auth/login", expected=(429,),
                                    data=invalid_login)
        ensure(response.json()["error"]["code"] == "LOGIN_RATE_LIMIT",
               "Login retry limit was not applied")
        passed("real_http_failed_login_rate_limit")

        temporary = people["temporary"]
        temp_name = temporary["username"]
        temp = temporary["client"]
        admin.call("PATCH", "/users/" + temp_name, json_body={"role": "ADMIN"})
        temp.login(temp_name, temporary["password"])
        temp.call("GET", "/users")
        temp.call("PATCH", "/users/" + temp_name.upper(), expected=(404, 409),
                  json_body={"enabled": False})
        temp.call("PATCH", "/users/" + temp_name.upper(), expected=(404, 409),
                  json_body={"role": "MEMBER"})
        passed("administrator_self_lock_is_not_bypassed_by_username_case")
        admin.call("PATCH", "/users/" + temp_name, json_body={"role": "MEMBER"})
        temp.call("GET", "/users", expected=(401, 403))
        temp.login(temp_name, temporary["password"])
        admin.call("PATCH", "/users/" + temp_name, json_body={"enabled": False})
        temp.call("GET", "/projects", expected=(401,))
        admin.call("PATCH", "/users/" + temp_name, json_body={"enabled": True})
        temp.login(temp_name, temporary["password"])
        replacement = "R8!" + secrets.token_urlsafe(20)
        admin.call("POST", "/users/" + temp_name + "/reset-password", expected=(204,),
                   json_body={"password": replacement})
        temp.call("GET", "/projects", expected=(401,))
        temp.login(temp_name, replacement)
        temp.call("POST", "/auth/password", expected=(400, 401),
                  json_body={"currentPassword": "incorrect", "newPassword": replacement})
        new_own_password = "S7!" + secrets.token_urlsafe(20)
        temp.call("POST", "/auth/password", expected=(204,), json_body={
            "currentPassword": replacement, "newPassword": new_own_password,
        })
        temp.call("GET", "/projects", expected=(401,))
        temp.login(temp_name, new_own_password)
        admin.call("DELETE", "/users/" + temp_name, expected=(204,))
        temp.call("GET", "/projects", expected=(401,))
        passed("role_change_disable_reset_own_password_and_delete_revoke_sessions")

        project = decoded(admin.call("POST", "/projects", expected=(201,), json_body={
            "name": "独立负面验收 " + run_id, "description": "仅本次独立测试的隔离数据",
        }))
        project_id = project["id"]
        report["projectId"] = project_id
        for label, role in (("creator", "EDITOR"), ("reviewer", "REVIEWER"), ("viewer", "VIEWER")):
            admin.call("PUT", f"/projects/{project_id}/members/{people[label]['username']}",
                       json_body={"role": role})
        admin.call("PUT", f"/projects/{project_id}/members/{admin_name}",
                   expected=(409,), json_body={"role": "VIEWER"})
        admin.call("DELETE", f"/projects/{project_id}/members/{admin_name}", expected=(409,))
        outsider.call("GET", "/projects/" + project_id, expected=(403, 404))
        viewer.call("PATCH", "/projects/" + project_id, expected=(403,),
                    json_body={"name": "must not change"})
        creator.call("PUT", f"/projects/{project_id}/members/{people['outsider']['username']}",
                     expected=(403,), json_body={"role": "EDITOR"})
        passed("project_owner_and_membership_mutations_enforced")

        fields = {"projectId": project_id, "name": "独立权限与文件验证", "units": "mm", "upAxis": "Z"}
        fixture = ROOT / "backend/tests/fixtures/models/storage-lid-damaged.obj"
        raw = fixture.read_bytes()
        for person in (reviewer, viewer, outsider):
            person.call("POST", "/assets", expected=(403, 404), data=fields,
                        files={"file": ("damaged.obj", raw, "application/octet-stream")})
        creator.call("POST", "/assets", expected=(400,), data=fields | {"units": "unknown"},
                     files={"file": ("damaged.obj", raw, "application/octet-stream")})
        creator.call("POST", "/assets", expected=(400,), data=fields,
                     files={"file": ("damaged.txt", raw, "application/octet-stream")})
        creator.call("POST", "/assets", expected=(400,), data=fields,
                     files={"file": ("empty.obj", b"", "application/octet-stream")})
        creator.call("POST", "/assets", expected=(400,), data=fields,
                     files={"file": ("external.glb", malicious_external_glb(),
                                     "application/octet-stream")})
        passed("upload_roles_format_units_empty_and_external_glb_rejected")

        uploaded = decoded(creator.call("POST", "/assets", expected=(201,), data=fields,
                                        files={"file": (fixture.name, raw, "application/octet-stream")}))
        asset_id, task_id = uploaded["id"], uploaded["taskId"]
        report["assetId"], report["taskId"] = asset_id, task_id
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            task = decoded(creator.call("GET", "/jobs/" + task_id))
            if task["status"] in ("COMPLETED", "FAILED", "CANCELLED"):
                break
            time.sleep(1)
        ensure(task["status"] == "COMPLETED", "Real analysis did not complete")
        detail = decoded(creator.call("GET", "/assets/" + asset_id))
        source = next(version for version in detail["versions"] if version["kind"] == "SOURCE")
        original = next(file for file in source["files"] if file["role"] == "source")
        stored = creator.call("GET", "/files/" + original["id"] + "/content").content
        ensure(stored == raw and original["sha256"] == hashlib.sha256(raw).hexdigest(),
               "Original source bytes/hash changed")
        outsider.call("GET", "/assets/" + asset_id, expected=(403, 404))
        outsider.call("GET", "/files/" + original["id"] + "/content", expected=(403, 404))
        viewer.call("POST", "/assets/" + asset_id + "/plans", expected=(403,),
                    json_body={"goal": "must not plan"})
        reviewer.call("POST", "/assets/" + asset_id + "/analyze", expected=(403,))
        admin.call("POST", "/assets/" + asset_id + "/decisions", expected=(400, 409),
                   json_body={"candidateVersionId": source["id"], "decision": "ADOPT",
                              "note": "source is not candidate"})
        passed("source_immutability_cross_project_file_and_operation_access")

        admin.call("DELETE", f"/projects/{project_id}/members/{people['creator']['username']}",
                   expected=(204,))
        creator.call("GET", "/projects/" + project_id, expected=(403, 404))
        creator.call("GET", "/assets/" + asset_id, expected=(403, 404))
        creator.call("GET", "/jobs/" + task_id, expected=(403, 404))
        task_list = decoded(creator.call("GET", "/jobs"))
        ensure(not any(item["id"] == task_id for item in task_list["items"]),
               "Removed member still sees owned project task through task list")
        passed("removed_creator_cannot_read_task_detail_or_global_list")

        # Re-add only as VIEWER to ensure authorization is computed from the current role.
        admin.call("PUT", f"/projects/{project_id}/members/{people['creator']['username']}",
                   json_body={"role": "VIEWER"})
        creator.call("GET", "/assets/" + asset_id)
        creator.call("POST", "/jobs/" + task_id + "/cancel", expected=(403,))
        creator.call("POST", "/assets/" + asset_id + "/plans", expected=(403,),
                     json_body={"goal": "must not execute"})
        passed("readded_viewer_does_not_retain_former_editor_rights")

        # Internal gateways use independent credentials and reject guessed/expired leases.
        with httpx.Client(timeout=15, trust_env=False) as internal:
            origin = base.removesuffix("/api/v1")
            hello = {"workerId": "qa-negative-" + run_id, "capabilities": ["AGENT_PLAN"]}
            worker_header = {"Authorization": "Bearer " + config["WORKER_TOKEN"]}
            harness_header = {"Authorization": "Bearer " + config["HARNESS_TOKEN"]}
            response = internal.post(origin + "/internal/harness/tasks/claim",
                                     headers=worker_header, json=hello)
            ensure(response.status_code == 401, "Worker token accesses Harness gateway")
            response = internal.post(origin + "/internal/worker/tasks/claim",
                                     headers=harness_header, json=hello)
            ensure(response.status_code == 401, "Harness token accesses Worker gateway")
            response = internal.get(origin + f"/internal/worker/tasks/{task_id}/input",
                                    headers=worker_header | {"X-Task-Lease": "invalid-lease"})
            ensure(response.status_code == 409, "Invalid lease can read source")
            response = internal.post(origin + f"/internal/worker/tasks/{task_id}/complete",
                                     headers=worker_header,
                                     json={"leaseToken": "invalid-lease", "result": {}})
            ensure(response.status_code == 409, "Invalid lease can overwrite completed task")
        passed("internal_token_separation_and_invalid_lease_read_write_rejected")
        admin.call("DELETE", "/projects/" + project_id, expected=(409,))
        passed("project_with_real_asset_cannot_be_deleted")
        report["status"] = "PASS"
    except Exception as error:
        report["status"] = "FAIL"
        report["error"] = str(error) if isinstance(error, Failure) else type(error).__name__
        raise
    finally:
        report["finishedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
        (out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
        for item in clients:
            item.close()
        print("Independent evidence: " + str(out), flush=True)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Prepare/clean an empty project and isolated identities for real role-navigation UI checks."""
import argparse
import json
from pathlib import Path
import sys
import uuid

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from acceptance import Session
from dev import environment

STATE = ROOT / ".run/role-navigation-qa.json"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cleanup", action="store_true")
    args = parser.parse_args()
    env = environment()
    base = env.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    admin = Session(base)
    admin.login(env["APP_ADMIN_USERNAME"], env["APP_ADMIN_PASSWORD"])
    if args.cleanup:
        state = json.loads(STATE.read_text())
        project = next((project for project in admin.request("/projects") if project["id"] == state["projectId"]), None)
        if project:
            assert project["name"].startswith("导航角色检查 ")
            admin.request("/projects/" + project["id"], "DELETE", expected=(204,))
        for name in state["users"].values():
            assert name.startswith("navqa_")
            admin.request("/users/" + name, "DELETE", expected=(204,))
        state["cleaned"] = True
        STATE.write_text(json.dumps(state, indent=2) + "\n")
        print(json.dumps({"cleaned": True, "accounts": len(state["users"]), "modelsInvoked": False}))
        return
    if STATE.exists() and not json.loads(STATE.read_text()).get("cleaned"):
        raise RuntimeError("Clean existing role-navigation QA before preparing another batch")
    suffix = uuid.uuid4().hex[:8]
    state = {"projectId": None, "users": {}, "cleaned": False}
    STATE.parent.mkdir(parents=True, exist_ok=True)

    def save():
        STATE.write_text(json.dumps(state, indent=2) + "\n")

    def provision(role, assignments):
        name = "navqa_" + role.lower() + "_" + suffix
        admin.request("/personnel", "POST", {"username": name, "displayName": "导航检查 · " + role, "password": "123456",
                                            "role": "MEMBER", "enabled": True, "assignments": assignments}, expected=(201,))
        state["users"][role] = name
        save()
        return name

    owner = provision("OWNER", [])
    owner_session = Session(base)
    owner_session.login(owner, "123456")
    project = owner_session.request("/projects", "POST", {"name": "导航角色检查 " + suffix, "description": "Empty QA project for menu visibility only"}, expected=(201,))
    state["projectId"] = project["id"]
    save()
    for role in ("EDITOR", "REVIEWER", "VIEWER"):
        provision(role, [{"projectId": project["id"], "role": role}])
    print(json.dumps(state))


if __name__ == "__main__":
    main()

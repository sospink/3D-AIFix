#!/usr/bin/env python3
"""Real local API + MySQL + S3 + Python round-trip; does not invoke repair or AI."""
import http.cookiejar
import json
from pathlib import Path
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from dev import ROOT, environment

env = environment()
base = env.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/")
cookies = http.cookiejar.CookieJar()
http = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cookies), urllib.request.ProxyHandler({}))
csrf = {}


def request(path, body=None, form=False):
    headers = {}
    data = None
    if body is not None:
        headers["Content-Type"] = "application/x-www-form-urlencoded" if form else "application/json"
        data = urllib.parse.urlencode(body).encode() if form else json.dumps(body).encode()
        headers[csrf["headerName"]] = csrf["token"]
    req = urllib.request.Request(base + path, data=data, headers=headers)
    with http.open(req, timeout=15) as response:
        return json.load(response)["data"]


def main():
    global csrf
    csrf = request("/api/v1/auth/csrf")
    request("/api/v1/auth/login", {"username": env["APP_ADMIN_USERNAME"], "password": env["APP_ADMIN_PASSWORD"]}, form=True)
    csrf = request("/api/v1/auth/csrf")
    projects = request("/api/v1/projects")
    project = next((p for p in projects if p["name"] == "平台联通验证"), None)
    if project is None:
        project = request("/api/v1/projects", {"name": "平台联通验证", "description": "Framework bootstrap verification; not a repaired asset"})
    storage = request("/api/v1/system/storage-probe", {})
    assert storage["roundTrip"] is True
    job = request("/api/v1/jobs", {"type": "SYSTEM_PROBE", "payload": {"reason": "bootstrap-check"}})
    worker_python = env.get("WORKER_PYTHON", str(ROOT / "services/worker/.venv/bin/python"))
    subprocess.run([worker_python, "-m", "aifix_worker", "--once"], cwd=ROOT, env=env, check=True)
    for _ in range(20):
        result = request("/api/v1/jobs/" + job["id"])
        if result["status"] == "COMPLETED":
            break
        time.sleep(.5)
    assert result["status"] == "COMPLETED", result["status"]
    decoded = json.loads(result["result_json"])
    assert decoded["kind"] == "SYSTEM_PROBE"
    summary = {"projectPersistence": True, "storageRoundTrip": True,
               "workerTask": result["status"], "python": decoded["python"],
               "taskId": job["id"], "system": request("/api/v1/system/status")}
    output = ROOT / ".run/smoke-result.json"
    output.parent.mkdir(exist_ok=True)
    output.write_text(json.dumps(summary, indent=2))
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

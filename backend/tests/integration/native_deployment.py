#!/usr/bin/env python3
"""Verify the named cloud deployment with existing accounts and one CPU-only QA input."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import sys
import time
import uuid
import zipfile

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from acceptance import Session, require  # noqa: E402
from dev import environment  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", default="http://106.75.139.179:3000/api/v1")
    parser.add_argument("--read-only", action="store_true")
    parser.add_argument("--retry-cpu", action="store_true",
                        help="Explicitly retry one known failed CPU analysis after a deployment fix")
    args = parser.parse_args()
    env = environment()
    output = ROOT / ".run/native-deploy"
    output.mkdir(parents=True, exist_ok=True)
    report = {"status": "RUNNING", "base": args.base, "checks": [], "resourceIds": {}}
    target = output / ("cloud-final-readonly.json" if args.read_only else "cloud-verification.json")
    if target.exists() and not args.read_only:
        report = json.loads(target.read_text())
        require(report["status"] != "PASS", "Already verified; use --read-only")

    def save():
        target.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")

    def passed(name, **details):
        report["checks"] = [item for item in report["checks"] if item["name"] != name]
        report["checks"].append({"name": name, "status": "PASS", **details})
        save()
        print("PASS " + name, flush=True)

    accounts = {}
    for name in ("admin", "project_manager", "model_operator", "quality_reviewer", "asset_viewer"):
        session = Session(args.base)
        identity = session.login(name, env["APP_ADMIN_PASSWORD"])
        require(identity["authenticated"], "Existing account could not authenticate")
        accounts[name] = session
    passed("five_existing_accounts_login")
    admin, viewer = accounts["admin"], accounts["asset_viewer"]
    viewer.request("/users", expected=(403,))
    Session(args.base).request("/projects", expected=(401,))
    passed("anonymous_and_viewer_permissions")
    system = admin.request("/system/status")
    require(all(system[key] == "UP" for key in ("api", "database", "storage", "worker")),
            "Core services are not healthy")
    require(system["harness"] == "NOT_CONFIGURED", "Deferred model route must remain unconfigured")
    passed("cloud_services_up_and_model_truthfully_deferred", system=system)
    baseline = json.loads((ROOT / ".run/presentation-workflow/report.json").read_text())
    local = json.loads((ROOT / ".run/p1-20261207/baseline-manifests.json").read_text())
    project = baseline["projectId"]
    assets = viewer.request("/assets?projectId=" + project + "&source=ALL&stage=archived")
    require(assets["total"] == 3, "Formal archived asset count differs")
    passed("three_formal_assets_visible")
    for name, case in baseline["cases"].items():
        manifest = viewer.request("/archives/" + case["archiveId"] + "/manifest", binary=True)
        require(hashlib.sha256(manifest).hexdigest() == local[case["archiveId"]]["manifestSha256"],
                "Frozen manifest bytes differ")
        if not args.read_only:
            bundle = viewer.request("/archives/" + case["archiveId"] + "/export", binary=True)
            with zipfile.ZipFile(io.BytesIO(bundle)) as archive:
                require(archive.read("manifest.json") == manifest, "Archive ZIP manifest differs")
                index = json.loads(archive.read("bundle-index.json"))
                for item in index["files"]:
                    content = archive.read(item["path"])
                    require(hashlib.sha256(content).hexdigest() == item["sha256"],
                            "Archived model/report bytes differ")
        evidence = admin.request("/archives/" + case["archiveId"] + "/evidence")
        require(evidence["status"] == "CONFIRMED", "Stored blockchain receipt differs")
        passed(name + "_frozen_archive_and_receipt")
    console = admin.request("/agent/console/status?projectId=" + project)
    require(console["available"] and console["readOnly"], "Read-only native console is not ready")
    passed("native_console_authorized_and_ready")
    if not args.read_only:
        before = {row["id"] for row in admin.request("/projects")}
        run_id = uuid.uuid4().hex[:10]
        ids = report["resourceIds"]
        if not ids.get("projectId"):
            qa = admin.request("/projects", "POST", {
                "name": "云端部署核查 " + run_id,
                "description": "Disposable CPU-only deployment validation; no AI or archive",
            }, expected=(200, 201))
            ids.update(projectId=qa["id"], existingProjectIds=sorted(before))
            save()
        if not ids.get("assetId"):
            asset = admin.request("/assets", "POST", multipart=({
                "projectId": ids["projectId"], "name": "部署CPU网格核查 " + run_id,
                "units": "mm", "upAxis": "Z", "sourceType": "LOCAL_IMPORT",
            }, ROOT / "backend/tests/fixtures/models/ply-open-box-ascii.ply"), expected=(200, 201))
            ids.update(assetId=asset["id"], taskId=asset["taskId"], taskIds=[asset["taskId"]])
        save()
        task = admin.request("/jobs/" + ids["taskId"])
        if task["status"] == "FAILED" and args.retry_cpu:
            ids.setdefault("taskIds", [ids["taskId"]])
            retry = admin.request("/assets/" + ids["assetId"] + "/analyze", "POST", {},
                                  expected=(200, 201))
            ids["taskId"] = retry["id"]
            ids["taskIds"].append(retry["id"])
            save()
        deadline = time.monotonic() + 100
        while True:
            task = admin.request("/jobs/" + ids["taskId"])
            require(task["status"] not in ("FAILED", "CANCELLED"), "Cloud CPU analysis failed")
            if task["status"] == "COMPLETED":
                break
            require(time.monotonic() < deadline, "Cloud CPU analysis timed out")
            time.sleep(1)
        detail = admin.request("/assets/" + ids["assetId"])
        report["resourceIds"]["versionIds"] = [row["id"] for row in detail["versions"]]
        report["resourceIds"]["fileIds"] = [
            item["id"] for version in detail["versions"] for item in version.get("files", [])]
        require(len(report["resourceIds"]["fileIds"]) >= 4, "CPU artifacts not published")
        for version in detail["versions"]:
            for item in version.get("files", []):
                raw = admin.request("/files/" + item["id"] + "/content", binary=True)
                require(hashlib.sha256(raw).hexdigest() == item["sha256"],
                        "Cloud published artifact hash differs")
        passed("real_cloud_upload_mysql_queue_cpu_analysis_artifact_roundtrip")
    report["status"] = "PASS"
    save()
    print(json.dumps({"status": "PASS", "checks": len(report["checks"]),
                      "report": str(target), "resourceIds": report["resourceIds"]}))


if __name__ == "__main__":
    main()

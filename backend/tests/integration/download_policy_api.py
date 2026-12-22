#!/usr/bin/env python3
"""Independent live download-policy acceptance; no model calls or synthetic task publication."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
import hashlib
import io
import json
from pathlib import Path
import secrets
import sys
from threading import Barrier
import time
import uuid
import zipfile

from context_api import png, wait_analysis
from negative_api import Client, decoded, ensure

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from dev import environment  # noqa: E402

ROLES = ("OWNER", "EDITOR", "REVIEWER", "VIEWER")
CATEGORIES = ("SOURCE", "WORKING", "CANDIDATE", "REPORT", "REFERENCE", "ARCHIVE")


def all_rules(allowed=True):
    return {role: dict.fromkeys(CATEGORIES, allowed) for role in ROLES}


def relative(url):
    ensure(url.startswith("/api/v1/"), "Unexpected file transport origin")
    return url.removeprefix("/api/v1")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sample-project", required=True,
                        help="Explicitly approved, isolated current-run UI acceptance project.")
    parser.add_argument("--sample-archive", required=True,
                        help="Existing genuine CPU repair archive in that approved project.")
    parser.add_argument("--allow-sample-policy-changes", action="store_true",
                        help="Permit temporary policy/member changes; restore all-true in finally.")
    args = parser.parse_args()
    if not args.allow_sample_policy_changes:
        parser.error("Require explicit --allow-sample-policy-changes for the isolated test project.")
    for value in (args.sample_project, args.sample_archive):
        ensure(len(value) == 36 and all(c in "0123456789abcdef-" for c in value),
               "Only explicit project/archive UUIDs are accepted")
    config = environment()
    base = config.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    output = ROOT / ".run/download-policy-negative" / uuid.uuid4().hex[:10]
    output.mkdir(parents=True, exist_ok=True)
    run_id = output.name
    clients, sample_members = [], []
    report = {
        "runId": run_id, "source": "INDEPENDENT_REAL_DOWNLOAD_POLICY_API",
        "sampleProjectId": args.sample_project, "sampleArchiveId": args.sample_archive,
        "modelCallsMade": False, "workerResultsSynthesized": False,
        "databaseWritesThroughApiOnly": True, "checks": [], "status": "RUNNING",
        "notTested": [
            "drm_or_prevention_of_saving_bytes_already_received",
            "real_image_archive_zip_policy_denial",
            "permission_revocation_during_inflight_s3_read",
            "browser_ui_draft_conflict_interaction",
        ],
    }

    def client():
        result = Client(base)
        result.http.timeout = 90
        clients.append(result)
        return result

    def passed(name, **evidence):
        report["checks"].append({"name": name, "status": "PASS", **evidence})
        (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
        print("PASS " + name, flush=True)

    admin = None
    try:
        admin = client()
        admin.login(config["APP_ADMIN_USERNAME"], config["APP_ADMIN_PASSWORD"])
        sample_project = decoded(admin.call("GET", "/projects/" + args.sample_project))
        sample_archive = decoded(admin.call("GET", "/archives/" + args.sample_archive))
        ensure(sample_archive["projectId"] == args.sample_project,
               "Approved archive does not belong to the explicit sample project")
        ensure(sample_project["status"] == "ACTIVE",
               "Sample project unexpectedly archived; do not alter its lifecycle")
        initial_sample = decoded(admin.call(
            "GET", f"/projects/{args.sample_project}/download-policy"))
        ensure(initial_sample["rules"] == all_rules(),
               "Sample policy was not all-true before independent acceptance")
        sample_manifest = sample_archive["manifest"]
        ensure(not (sample_manifest.get("contextSnapshot") or {}).get("references"),
               "The authorized sample is expected to have no reference image")
        sample_files = {}
        for version_key, category in (("source", "SOURCE"), ("input", "WORKING"),
                                      ("candidate", "CANDIDATE")):
            version = sample_manifest[version_key]
            for item in version["files"]:
                actual_category = "REPORT" if item["role"] == "report" else category
                sample_files.setdefault(actual_category, []).append(item)
        ensure(set(sample_files) == {"SOURCE", "WORKING", "CANDIDATE", "REPORT"},
               "Sample archive lacks real source/input/candidate/report categories")

        people = {}
        for role in ("owner", "editor", "reviewer", "viewer", "outsider"):
            username = "dp_" + run_id + "_" + role
            password = "D9!" + secrets.token_urlsafe(20)
            admin.call("POST", "/users", expected=(201,), json_body={
                "username": username, "displayName": "独立下载策略验收 " + role,
                "password": password, "role": "MEMBER",
            })
            account = client()
            account.login(username, password)
            people[role] = {"username": username, "password": password, "client": account}
        owner = people["owner"]["client"]
        project = decoded(owner.call("POST", "/projects", expected=(201,), json_body={
            "name": "下载策略独立验收 " + run_id,
            "description": "隔离合成数据；验证当前文件字节授权，不声明防复制或扫描精度。",
        }))
        project_id = project["id"]
        report["projectId"] = project_id
        path = f"/projects/{project_id}/download-policy"
        sample_path = f"/projects/{args.sample_project}/download-policy"
        for role in ("editor", "reviewer", "viewer"):
            name = people[role]["username"]
            owner.call("PUT", f"/projects/{project_id}/members/{name}",
                       json_body={"role": role.upper()})
            admin.call("PUT", f"/projects/{args.sample_project}/members/{name}",
                       json_body={"role": role.upper()})
            sample_members.append(name)
        anonymous, outsider = client(), people["outsider"]["client"]

        def policy(account=owner, project_path=path):
            return decoded(account.call("GET", project_path))

        def save(rules, account=owner, project_path=path, revision=None, expected=(200,)):
            if revision is None:
                revision = policy(account, project_path)["revision"]
            return account.call("PUT", project_path, expected=expected,
                                json_body={"revision": revision, "rules": rules})

        defaults = policy()
        ensure(defaults["revision"] == 0 and defaults["rules"] == all_rules(),
               "New project did not default to all-true revision zero")
        for role in ROLES:
            account = owner if role == "OWNER" else people[role.lower()]["client"]
            snapshot = policy(account)
            ensure(snapshot["currentRole"] == role and snapshot["effective"] == all_rules()[role],
                   "Policy role/effective projection disagrees")
            ensure(snapshot["canManage"] is (role == "OWNER"), "canManage projection incorrect")
        anonymous.call("GET", path, expected=(401,))
        outsider.call("GET", path, expected=(404,))
        for role in ("editor", "reviewer", "viewer"):
            save(all_rules(), people[role]["client"], expected=(403,))
        outsider.call("PUT", path, expected=(404,),
                      json_body={"revision": 0, "rules": all_rules()})
        owner.call("PUT", path, expected=(403,), csrf=False,
                   json_body={"revision": 0, "rules": all_rules()})
        passed("default_matrix_current_roles_permissions_cross_project_and_csrf")

        for revision in (None, True, "0", -1, 0.0, 1.5, 2147483647):
            owner.call("PUT", path, expected=(400,),
                       json_body={"revision": revision, "rules": all_rules()})
        malformed = []
        value = all_rules()
        value.pop("VIEWER")
        malformed.append(value)
        value = all_rules()
        value["EXTRA"] = dict(value["OWNER"])
        malformed.append(value)
        for invalid in ("false", 0, 1, None, [], {}):
            value = all_rules()
            value["VIEWER"]["SOURCE"] = invalid
            malformed.append(value)
        value = all_rules()
        value["VIEWER"].pop("ARCHIVE")
        malformed.append(value)
        for rules in malformed:
            save(rules, expected=(400,), revision=0)
        owner.call("PUT", path, expected=(400,),
                   json_body={"revision": 0, "rules": all_rules(), "unknown": 1})
        ensure(policy()["revision"] == 0, "Malformed policy request changed revision")
        passed("strict_four_by_six_boolean_matrix_revision_and_field_validation")

        source = (ROOT / "backend/tests/fixtures/models/storage-lid-damaged.obj").read_bytes()
        asset = decoded(owner.call("POST", "/assets", expected=(201,), data={
            "projectId": project_id, "name": "下载策略合成盖板 " + run_id,
            "units": "mm", "upAxis": "Z",
        }, files={"file": ("policy-lid.obj", source, "application/octet-stream")}))
        actual, canonical = wait_analysis(owner, asset["id"])
        report["assetId"] = actual["id"]
        source_version = next(item for item in actual["versions"] if item["kind"] == "SOURCE")
        source_url = relative(source_version["files"][0]["contentUrl"])
        working_files = [item for item in canonical["files"] if item["role"] != "report"]
        report_file = next(item for item in canonical["files"] if item["role"] == "report")
        context_path = f"/assets/{actual['id']}/versions/{canonical['id']}"
        image = png()
        bundle = decoded(owner.call("POST", context_path + "/references", data={
            "revision": "0", "title": "权限合成参考图", "description": "仅验证PNG字节访问",
        }, files={"file": ("policy-reference.png", image, "image/png")}))
        image_ref = next(item for item in bundle["references"] if item["kind"] == "IMAGE")
        image_url = relative(image_ref["file"]["contentUrl"])
        for file_path in [source_url, relative(working_files[0]["contentUrl"]),
                          relative(report_file["contentUrl"]), image_url]:
            response = owner.call("GET", file_path)
            ensure("no-store" in response.headers.get("cache-control", ""), "Byte response is cacheable")
            anonymous.call("GET", file_path, expected=(401,))
            outsider.call("GET", file_path, expected=(404,))
        ensure(hashlib.sha256(owner.call("GET", source_url).content).hexdigest()
               == hashlib.sha256(source).hexdigest(), "Original bytes changed")
        passed("real_source_working_report_and_png_bytes_use_current_auth_and_no_store")

        # Each role's source flag changes only that role, with no cookie/session replacement.
        for role in ROLES:
            rules = all_rules()
            rules[role]["SOURCE"] = False
            save(rules)
            denied = owner if role == "OWNER" else people[role.lower()]["client"]
            denied.call("GET", source_url, expected=(403,))
            denied.call("GET", source_url + "?download=true", expected=(403,))
            effective = policy(denied)
            ensure(effective["effective"]["SOURCE"] is False and effective["currentRole"] == role,
                   "Current effective flags did not change")
            allowed = people["viewer"]["client"] if role != "VIEWER" else people["editor"]["client"]
            allowed.call("GET", source_url)
        save(all_rules())
        passed("four_current_role_source_flags_apply_without_reauthentication_or_url_bypass")

        rules = all_rules()
        rules["VIEWER"]["WORKING"] = False
        save(rules)
        viewer = people["viewer"]["client"]
        for file in working_files:
            viewer.call("GET", relative(file["contentUrl"]), expected=(403,))
        viewer.call("GET", source_url)
        viewer.call("GET", relative(report_file["contentUrl"]))
        rules["REVIEWER"]["REPORT"] = False
        save(rules)
        reviewer = people["reviewer"]["client"]
        reviewer.call("GET", relative(report_file["contentUrl"]), expected=(403,))
        reviewer.call("GET", relative(working_files[0]["contentUrl"]))
        rules["EDITOR"]["REFERENCE"] = False
        save(rules)
        editor = people["editor"]["client"]
        editor.call("GET", image_url, expected=(403,))
        editor.call("GET", image_url + "?download=true", expected=(403,))
        editor.call("GET", context_path + "/context")
        editor.call("GET", source_url)
        save(all_rules())
        passed("server_classifies_working_report_priority_and_reference_independently")

        previous = policy()
        changed = all_rules()
        changed["VIEWER"]["SOURCE"] = False
        saved = decoded(save(changed, revision=previous["revision"]))
        ensure(saved["revision"] == previous["revision"] + 1
               and saved["updatedBy"] == people["owner"]["username"] and saved["updatedAt"],
               "Policy save metadata incomplete")
        stale_rules = all_rules()
        stale_rules["EDITOR"]["REPORT"] = False
        stale_copy = deepcopy(stale_rules)
        stale = save(stale_rules, revision=previous["revision"], expected=(409,))
        ensure("已更新" in stale.json()["error"]["message"], "Conflict does not tell caller to reread")
        ensure(stale_rules == stale_copy, "Test input unexpectedly mutated")
        ensure(policy()["rules"] == changed, "Stale save overwrote current policy")
        second_owner = client()
        second_owner.login(people["owner"]["username"], people["owner"]["password"])
        barrier = Barrier(2)
        choices = [all_rules(), all_rules()]
        choices[0]["EDITOR"]["SOURCE"] = False
        choices[1]["REVIEWER"]["REPORT"] = False

        def competing_save(index):
            barrier.wait()
            return save(choices[index], [owner, second_owner][index],
                        revision=saved["revision"], expected=(200, 409))

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(competing_save, (0, 1)))
        ensure(sorted(item.status_code for item in results) == [200, 409],
               "Concurrent same-revision saves did not have exactly one winner")
        ensure(policy()["rules"] in choices, "Concurrent save produced mixed rule matrix")
        save(all_rules())
        passed("revision_conflict_metadata_and_concurrent_save_preserve_whole_matrix")

        # Current IAM role is read at access time, not cached when the user logged in.
        rules = all_rules()
        rules["VIEWER"]["SOURCE"] = False
        save(rules)
        viewer.call("GET", source_url, expected=(403,))
        name = people["viewer"]["username"]
        owner.call("PUT", f"/projects/{project_id}/members/{name}",
                   json_body={"role": "EDITOR"})
        ensure(policy(viewer)["currentRole"] == "EDITOR", "Old session retained old project role")
        viewer.call("GET", source_url)
        owner.call("PUT", f"/projects/{project_id}/members/{name}",
                   json_body={"role": "VIEWER"})
        viewer.call("GET", source_url, expected=(403,))
        fresh_viewer = client()
        fresh_viewer.login(name, people["viewer"]["password"])
        fresh_viewer.call("GET", source_url, expected=(403,))
        owner.call("DELETE", f"/projects/{project_id}/members/{name}", expected=(204,))
        viewer.call("GET", source_url, expected=(404,))
        fresh_viewer.call("GET", path, expected=(404,))
        owner.call("PUT", f"/projects/{project_id}/members/{name}",
                   json_body={"role": "VIEWER"})
        save(all_rules())
        passed("role_changes_and_revocation_immediately_affect_old_and_fresh_sessions")

        # Internal Worker has an independent lease transport. Denying Web bytes must not stop CPU analysis.
        save(all_rules(False))
        tiny = b"v 0 0 0\nv 20 0 0\nv 0 0 20\nf 1 3 2\n"
        denied_asset = decoded(owner.call("POST", "/assets", expected=(201,), data={
            "projectId": project_id, "name": "内部租约仍可分析 " + run_id,
            "units": "mm", "upAxis": "Y",
        }, files={"file": ("denied-web.obj", tiny, "application/octet-stream")}))
        denied_detail, denied_version = wait_analysis(owner, denied_asset["id"])
        ensure(denied_version["analysis"]["vertexCount"] == 3
               and denied_version["analysis"]["faceCount"] == 1,
               "Actual Worker analysis failed when Web bytes denied")
        for version in denied_detail["versions"]:
            for file in version["files"]:
                owner.call("GET", relative(file["contentUrl"]), expected=(403,))
        ensure(policy()["canManage"] is True, "OWNER byte denial locked policy controls")
        admin.call("GET", source_url, expected=(403,))
        save(all_rules())
        passed("all_web_bytes_denied_still_allows_real_lease_worker_analysis_and_owner_recovery")

        revision = decoded(owner.call("GET", "/projects/" + project_id))["revision"]
        owner.call("POST", f"/projects/{project_id}/archive",
                   json_body={"revision": revision, "reason": "归档安全设置仍可维护验收"})
        rules = all_rules()
        rules["OWNER"] = dict.fromkeys(CATEGORIES, False)
        save(rules)
        owner.call("GET", source_url, expected=(403,))
        admin.call("GET", source_url, expected=(403,))
        ensure(policy()["canManage"] is True, "Archived OWNER cannot read policy settings")
        save(all_rules())
        owner.call("GET", source_url)
        revision = decoded(owner.call("GET", "/projects/" + project_id))["revision"]
        owner.call("POST", f"/projects/{project_id}/restore", json_body={"revision": revision})
        passed("archived_project_owner_and_admin_can_maintain_policy_without_byte_bypass")

        candidate_urls = [relative(file["contentUrl"])
                          for file in sample_files["CANDIDATE"]]
        for url in candidate_urls:
            viewer.call("GET", url)
        for category in ("SOURCE", "WORKING", "CANDIDATE", "REPORT", "ARCHIVE"):
            rules = all_rules()
            rules["VIEWER"][category] = False
            save(rules, admin, sample_path)
            if category in sample_files:
                for file in sample_files[category]:
                    viewer.call("GET", relative(file["contentUrl"]), expected=(403,))
            for endpoint in ("export-info", "export"):
                response = viewer.call("GET", f"/archives/{args.sample_archive}/{endpoint}",
                                       expected=(403,))
                ensure(not response.content.startswith(b"PK"),
                       "Denied ZIP returned a partial success archive")
            if category == "ARCHIVE":
                viewer.call("GET", "/archives/" + args.sample_archive, expected=(403,))
                viewer.call("GET", f"/archives/{args.sample_archive}/manifest", expected=(403,))
                # Candidate bytes remain independent from the archive-only setting.
                viewer.call("GET", candidate_urls[0])
        save(all_rules(), admin, sample_path)
        passed("real_candidate_patch_preview_and_each_required_zip_category_are_enforced")

        rules = all_rules()
        rules["VIEWER"]["REFERENCE"] = False
        save(rules, admin, sample_path)
        info = decoded(viewer.call("GET", f"/archives/{args.sample_archive}/export-info"))
        ensure(info["includesReferenceImages"] is False
               and "REFERENCE" not in info["requiredCategories"],
               "Image-free archive claims a required reference category")
        exported = viewer.call("GET", f"/archives/{args.sample_archive}/export")
        ensure(exported.headers["content-type"].startswith("application/zip")
               and "no-store" in exported.headers.get("cache-control", ""),
               "Real image-free export transport incorrect")
        with zipfile.ZipFile(io.BytesIO(exported.content)) as zipped:
            index = json.loads(zipped.read("bundle-index.json"))
            ensure(not any(item["reference"] for item in index["files"]),
                   "Image-free archive exported an unexpected image")
            for item in index["files"]:
                data = zipped.read(item["path"])
                ensure(hashlib.sha256(data).hexdigest() == item["sha256"],
                       "Policy-authorized ZIP contains corrupted data")
        viewer.call("GET", f"/archives/{args.sample_archive}/manifest")
        (output / "image-free-policy-export.zip").write_bytes(exported.content)
        save(all_rules(), admin, sample_path)
        rules = all_rules()
        rules["OWNER"]["CANDIDATE"] = False
        save(rules, admin, sample_path)
        admin.call("GET", candidate_urls[0], expected=(403,))
        admin.call("GET", f"/archives/{args.sample_archive}/export", expected=(403,))
        ensure(policy(admin, sample_path)["currentRole"] == "OWNER",
               "Global ADMIN was not mapped to OWNER rules")
        save(all_rules(), admin, sample_path)
        passed("image_free_zip_does_not_require_reference_and_admin_has_no_content_override",
               actualZipSha256=hashlib.sha256(exported.content).hexdigest(),
               actualZipFileCount=len(index["files"]))

        # Whole-matrix/current-role responses must remain coherent while a different client writes.
        matrices = [all_rules(), all_rules()]
        matrices[1]["VIEWER"]["SOURCE"] = False
        matrices[1]["EDITOR"]["REPORT"] = False

        def read_matrix(_):
            snapshot = policy(viewer)
            ensure(snapshot["rules"] in matrices, "Read mixed a partially written rules matrix")
            ensure(snapshot["effective"] == snapshot["rules"][snapshot["currentRole"]],
                   "Effective row differs from current role in same response")
            return snapshot["revision"]

        with ThreadPoolExecutor(max_workers=3) as pool:
            reads = []
            for index in range(8):
                save(matrices[index % 2])
                reads.extend(pool.submit(read_matrix, number) for number in range(3))
            revisions = [future.result() for future in reads]
        save(all_rules())
        audit = decoded(owner.call("GET", "/audit?projectId=" + project_id + "&q=DOWNLOAD_POLICY_UPDATED&size=100"))
        ensure(audit["total"] >= 20, "Real policy changes lack project audit records")
        passed("concurrent_reads_are_whole_current_role_snapshots_and_policy_updates_are_audited",
               concurrentReadCount=len(revisions), policyAuditEvents=audit["total"])
        report["status"] = "PASS"
    except Exception as error:
        report["status"] = "FAIL"
        report["failure"] = str(error)
        raise
    finally:
        report["cleanup"] = {"samplePolicyRestoredAllTrue": False, "sampleMembersRemoved": []}
        if admin:
            try:
                current = decoded(admin.call("GET", f"/projects/{args.sample_project}/download-policy"))
                if current["rules"] != all_rules():
                    admin.call("PUT", f"/projects/{args.sample_project}/download-policy",
                               json_body={"revision": current["revision"], "rules": all_rules()})
                report["cleanup"]["samplePolicyRestoredAllTrue"] = True
            except Exception:
                report["cleanup"]["samplePolicyRestoreFailed"] = True
            for username in sample_members:
                try:
                    admin.call("DELETE", f"/projects/{args.sample_project}/members/{username}",
                               expected=(204,))
                    report["cleanup"]["sampleMembersRemoved"].append(username)
                except Exception:
                    report["cleanup"].setdefault("sampleMemberRemovalFailed", []).append(username)
        report["finishedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
        (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
        for account in clients:
            account.close()
        print("Evidence: " + str(output.relative_to(ROOT) / "report.json"), flush=True)


if __name__ == "__main__":
    main()

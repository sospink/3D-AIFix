#!/usr/bin/env python3
"""Real FISCO evidence acceptance for a newly adopted archive; never backfills history."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import secrets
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
    parser.add_argument("--archive-id", required=True)
    args = parser.parse_args()
    env = environment()
    base = env.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    admin = Session(base)
    run = uuid.uuid4().hex[:10]
    output = ROOT / ".run/blockchain-evidence" / run
    output.mkdir(parents=True, exist_ok=True)
    report = {"status": "RUNNING", "source": "REAL_API_FISCO_WEBASE",
              "archiveId": args.archive_id, "checks": [], "modelCallsMade": False}
    accounts = []

    def passed(name):
        report["checks"].append({"name": name, "status": "PASS"})
        print("PASS " + name, flush=True)

    try:
        admin.login(env["APP_ADMIN_USERNAME"], env["APP_ADMIN_PASSWORD"])
        path = "/archives/" + args.archive_id + "/evidence"
        archive = admin.request("/archives/" + args.archive_id)
        project = archive["projectId"]
        manifest_before = admin.request("/archives/" + args.archive_id + "/manifest", binary=True)
        deadline = time.monotonic() + 120
        while True:
            evidence = admin.request(path)
            if evidence["status"] == "CONFIRMED":
                break
            require(evidence["status"] in ("PENDING", "PROCESSING"),
                    "Evidence failed: " + str(evidence.get("errorCode")))
            require(time.monotonic() < deadline, "Evidence confirmation timed out")
            time.sleep(2)
        report["evidence"] = evidence
        passed("new_archive_automatically_confirmed_on_real_chain")
        raw = admin.request(path + "/payload", binary=True)
        digest = hashlib.sha256(raw).hexdigest()
        require(digest == evidence["evidenceHash"], "Frozen payload digest mismatch")
        payload = json.loads(raw)
        require(payload["archiveId"] == args.archive_id and payload["manifest"] == archive["manifest"],
                "Payload not bound to exact immutable archive")
        require(hashlib.sha256(raw + b" ").hexdigest() != digest,
                "Modified local copy did not invalidate commitment")
        (output / "evidence.json").write_bytes(raw)
        passed("exact_payload_and_modified_copy_digest_detection")
        check = admin.request(path + "/verify", "POST", {})
        require(check["chainStatus"] == "MATCH" and check["filesStatus"] == "MATCH",
                "Real chain or object-file verification failed")
        report["verification"] = check
        passed("real_chain_and_all_archived_file_bytes_match")
        bundle = admin.request("/archives/" + args.archive_id + "/export", binary=True)
        info = admin.request("/archives/" + args.archive_id + "/export-info")
        with zipfile.ZipFile(io.BytesIO(bundle)) as zipped:
            require(zipped.read("evidence.json") == raw, "ZIP evidence bytes changed")
            proof = json.loads(zipped.read("blockchain-receipt.json"))
            require(proof["transactionHash"] == evidence["transactionHash"], "Receipt sidecar mismatch")
            index = json.loads(zipped.read("bundle-index.json"))
            for item in index["supportingFiles"]:
                require(hashlib.sha256(zipped.read(item["path"])).hexdigest() == item["sha256"],
                        "ZIP supporting-file hash mismatch")
            require(info["fileCount"] == len(index["files"]) + len(index["supportingFiles"]),
                    "Export preflight file count mismatch")
        passed("zip_frozen_evidence_receipt_and_supporting_index")
        admin.request(path + "/retry", "POST", {}, expected=(409,))
        admin.request(path + "/verify", "POST", {"contractAddress": "injected"}, expected=(400,))
        Session(base).request(path, expected=(401,))
        passed("confirmed_not_requeued_untrusted_target_rejected_and_auth_required")
        for role in ("viewer", "outsider"):
            username = "chain_" + run + "_" + role
            password = "Aa1!" + secrets.token_urlsafe(18)
            admin.request("/users", "POST", {"username": username, "displayName": "链存证验收",
                          "password": password, "role": "MEMBER"}, expected=(200, 201))
            accounts.append(username)
            member = Session(base)
            member.login(username, password)
            if role == "outsider":
                member.request(path, expected=(403, 404))
                member.request(path + "/payload", expected=(403, 404), binary=True)
                member.request(path + "/verify", "POST", {}, expected=(403, 404))
            else:
                admin.request(f"/projects/{project}/members/{username}", "PUT",
                              {"role": "VIEWER"}, expected=(200, 201, 204))
                require(member.request(path)["status"] == "CONFIRMED", "Viewer cannot read evidence")
                member.request(path + "/retry", "POST", {}, expected=(403,))
                original = admin.request(f"/projects/{project}/download-policy")
                rules = json.loads(json.dumps(original["rules"]))
                rules["VIEWER"]["SOURCE"] = False
                try:
                    policy = admin.request(f"/projects/{project}/download-policy", "PUT",
                                           {"revision": original["revision"], "rules": rules})
                    member.request(path + "/payload", expected=(403,), binary=True)
                    denied = member.request(path + "/verify", "POST", {})
                    require(denied["chainStatus"] == "MATCH" and denied["filesStatus"] == "FORBIDDEN",
                            "Source policy bypassed through verification")
                finally:
                    current = admin.request(f"/projects/{project}/download-policy")
                    admin.request(f"/projects/{project}/download-policy", "PUT",
                                  {"revision": current["revision"], "rules": original["rules"]})
                    admin.request(f"/projects/{project}/members/{username}", "DELETE", expected=(200, 204))
        passed("cross_project_role_and_current_file_policy_enforced")
        require(admin.request("/archives/" + args.archive_id + "/manifest", binary=True) == manifest_before,
                "Blockchain metadata changed anchored archive manifest")
        passed("original_archive_manifest_unchanged")
        report["status"] = "PASS"
    except Exception as error:
        report["status"] = "FAIL"
        report["failure"] = str(error)
        raise
    finally:
        for username in accounts:
            admin.request("/users/" + username, "PATCH", {"enabled": False}, expected=(200, 204))
        (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
        print(str(output / "report.json"), flush=True)


if __name__ == "__main__":
    main()

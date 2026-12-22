#!/usr/bin/env python3
"""Read-only independent validation of actual ZIP exports and immutable snapshot files."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import stat
import sys
import time
import uuid
import zipfile

from negative_api import Client, decoded, ensure

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "backend/scripts"))
from dev import environment  # noqa: E402

DEFAULTS = ["e69577c9-1441-47fd-ac81-9d3d193e4d4b",
            "9f428539-5700-4ba1-bff2-87f09a31dc22"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive_ids", nargs="*", default=DEFAULTS)
    args = parser.parse_args()
    archives = args.archive_ids or DEFAULTS
    ensure(all(re.fullmatch(r"[0-9a-f-]{36}", value) for value in archives),
           "Only explicit archive UUIDs are accepted")
    config = environment()
    base = config.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/") + "/api/v1"
    output = ROOT / ".run/archive-export-independent" / uuid.uuid4().hex[:10]
    output.mkdir(parents=True, exist_ok=True)
    report = {"source": "INDEPENDENT_READ_ONLY_REAL_ARCHIVE_EXPORT", "businessWritesMade": False,
              "modelCallsMade": False, "status": "RUNNING", "archives": []}
    admin = Client(base)
    admin.http.timeout = 90
    try:
        admin.login(config["APP_ADMIN_USERNAME"], config["APP_ADMIN_PASSWORD"])
        for identifier in archives:
            archive = decoded(admin.call("GET", "/archives/" + identifier))
            info = decoded(admin.call("GET", f"/archives/{identifier}/export-info"))
            download = admin.call("GET", f"/archives/{identifier}/export")
            ensure(download.headers.get("content-type", "").startswith("application/zip"),
                   "Export is not actually a ZIP response")
            ensure(download.headers.get("cache-control") == "no-store", "Private export may be cached")
            ensure(download.headers.get("x-content-type-options") == "nosniff",
                   "Export response lacks nosniff")
            blob = download.content
            with zipfile.ZipFile(io.BytesIO(blob)) as zipped:
                members = zipped.infolist()
                names = [member.filename for member in members]
                ensure(len(names) == len(set(names)), "Duplicate ZIP paths")
                for member in members:
                    path = PurePosixPath(member.filename)
                    ensure(not path.is_absolute() and ".." not in path.parts
                           and "\\" not in member.filename, "Unsafe ZIP entry path")
                    ensure(not stat.S_ISLNK(member.external_attr >> 16), "ZIP contains a symlink")
                manifest = json.loads(zipped.read("manifest.json"))
                index = json.loads(zipped.read("bundle-index.json"))
                ensure(manifest == archive["manifest"],
                       "ZIP substituted current state for the immutable archive manifest")
                ensure(index["archiveId"] == identifier
                       and index["source"] == "IMMUTABLE_ARCHIVE_SNAPSHOT", "Index provenance invalid")
                entries = index["files"]
                ensure(len(entries) == info["fileCount"], "File count and info disagree")
                ensure(sum(item["byteSize"] for item in entries) == info["totalBytes"]
                       == index["totalBytes"], "Byte totals disagree")
                ensure(set(names) == {"manifest.json", "bundle-index.json", "README.txt"}
                       | {entry["path"] for entry in entries}, "Unindexed or missing bundled file")
                for item in entries:
                    data = zipped.read(item["path"])
                    ensure(len(data) == item["byteSize"], "Bundled file byte count mismatch")
                    ensure(hashlib.sha256(data).hexdigest() == item["sha256"],
                           "Bundled file SHA-256 mismatch")
                expected = {}
                for key in ("source", "input", "candidate"):
                    for file in manifest.get(key, {}).get("files", []):
                        expected[("file", file["id"])] = file
                for version in manifest.get("ancestry", []):
                    for file in version.get("files", []):
                        expected[("file", file["id"])] = file
                for reference in (manifest.get("contextSnapshot") or {}).get("references", []):
                    if reference.get("file"):
                        expected[("ref", reference["file"]["id"])] = reference["file"]
                ensure(len(expected) == len(entries), "Archive snapshot graph was not fully exported")
                for item in entries:
                    frozen = expected[("ref" if item["reference"] else "file", item["fileId"])]
                    ensure(item["sha256"] == frozen["sha256"] and item["byteSize"] == frozen["byteSize"],
                           "Bundle file differs from frozen snapshot metadata")
                template = manifest.get("templateSnapshot") or {}
                refs = (manifest.get("contextSnapshot") or {}).get("references", [])
                evidence = {"archiveId": identifier, "fileCount": len(entries),
                            "totalOriginalBytes": info["totalBytes"], "zipBytes": len(blob),
                            "zipSha256": hashlib.sha256(blob).hexdigest(),
                            "referenceFiles": sum(bool(item["reference"]) for item in entries),
                            "frozenReferenceCount": len(refs),
                            "frozenContextRevision": (manifest.get("contextSnapshot") or {}).get("revision"),
                            "frozenTemplateRevision": template.get("revision"), "status": "PASS"}
                # Real reference bytes must remain present even if current context removed the image.
                if refs:
                    asset = archive["assetId"]
                    version = manifest["contextSnapshot"]["assetVersionId"]
                    current = decoded(admin.call("GET", f"/assets/{asset}/versions/{version}/context"))
                    evidence["currentContextRevision"] = current["revision"]
                    evidence["currentReferenceCount"] = len(current["references"])
                report["archives"].append(evidence)
            (output / (identifier + ".zip")).write_bytes(blob)
            print("PASS actual_archive_zip_" + identifier, flush=True)
        report["status"] = "PASS"
    except Exception as error:
        report["status"] = "FAIL"
        report["failure"] = str(error)
        raise
    finally:
        admin.close()
        report["finishedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
        (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
        print("Evidence: " + str(output.relative_to(ROOT) / "report.json"), flush=True)


if __name__ == "__main__":
    main()

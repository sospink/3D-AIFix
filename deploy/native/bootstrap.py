#!/usr/bin/env python3
"""Initialize only this project's private credentials on the target server.

Run once as root with an explicitly prepared private seed JSON. Existing project
configuration, schema or bucket is a stop condition; this is not an overwrite
or recurring data synchronization command. No credential is printed or passed
to a child process as an argument.
"""
import json
import os
from pathlib import Path
import secrets
import shlex
import subprocess
import sys
import tempfile

BASE = Path("/opt/reform-aifix")
PRIVATE = BASE / "shared/.env.local"
DATABASE = "reform_aifix"
BUCKET = "reform-aifix"


def run(args, data=None):
    result = subprocess.run(args, input=data, capture_output=True)
    if result.returncode:
        raise RuntimeError("Project bootstrap command failed; private diagnostic required")
    return result.stdout


def main():
    if os.geteuid() != 0 or len(sys.argv) != 2 or PRIVATE.exists():
        raise SystemExit("Run once as root with a private seed; do not overwrite existing configuration")
    seed_path = Path(sys.argv[1])
    seed = json.loads(seed_path.read_text())
    allowed = {"APP_ADMIN_USERNAME", "APP_ADMIN_PASSWORD", "BLOCKCHAIN_ENABLED",
               "BLOCKCHAIN_FRONT_URL", "BLOCKCHAIN_CHAIN_ID", "BLOCKCHAIN_GROUP_ID",
               "BLOCKCHAIN_CONTRACT_ADDRESS", "BLOCKCHAIN_SIGNER_ADDRESS"}
    if set(seed) - allowed or not seed.get("APP_ADMIN_PASSWORD"):
        raise SystemExit("Unexpected seed fields")
    query = ("SELECT SCHEMA_NAME FROM information_schema.SCHEMATA "
             "WHERE SCHEMA_NAME='reform_aifix';")
    if run(["mysql", "--batch", "--skip-column-names"], query.encode()).strip():
        raise SystemExit("Project schema already exists; refusing first-time bootstrap")
    credentials = {}
    for line in Path("/etc/default/minio").read_text().splitlines():
        if line.strip().startswith(("MINIO_ROOT_USER=", "MINIO_ROOT_PASSWORD=")):
            name, value = line.strip().split("=", 1)
            parts = shlex.split(value)
            if len(parts) != 1:
                raise SystemExit("Unsupported existing MinIO environment format")
            credentials[name] = parts[0]
    if set(credentials) != {"MINIO_ROOT_USER", "MINIO_ROOT_PASSWORD"}:
        raise SystemExit("Existing MinIO root environment unavailable")
    with tempfile.TemporaryDirectory(prefix="reform-bootstrap-") as directory:
        folder = Path(directory)
        config = {
            "version": "10",
            "aliases": {"bootstrap": {
                "url": "http://127.0.0.1:19000",
                "accessKey": credentials["MINIO_ROOT_USER"],
                "secretKey": credentials["MINIO_ROOT_PASSWORD"],
                "api": "S3v4", "path": "auto",
            }},
        }
        path = folder / "config.json"
        path.write_text(json.dumps(config))
        path.chmod(0o600)
        command = ["mc", "--config-dir", str(folder), "--json"]
        listing = run(command + ["ls", "bootstrap"]).decode()
        if any(json.loads(line).get("key", "").rstrip("/") == BUCKET
               for line in listing.splitlines() if line.strip()):
            raise SystemExit("Project bucket already exists; refusing overwrite")
        policy = {
            "Version": "2012-10-17",
            "Statement": [
                {"Effect": "Allow",
                 "Action": ["s3:GetBucketLocation", "s3:ListBucket", "s3:ListBucketMultipartUploads"],
                 "Resource": ["arn:aws:s3:::" + BUCKET]},
                {"Effect": "Allow",
                 "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject",
                            "s3:AbortMultipartUpload", "s3:ListMultipartUploadParts"],
                 "Resource": ["arn:aws:s3:::" + BUCKET + "/*"]},
            ],
        }
        policy_file = folder / "policy.json"
        policy_file.write_text(json.dumps(policy))
        run(command + ["mb", "bootstrap/" + BUCKET])
        account = json.loads(run(command + [
            "admin", "accesskey", "create", "bootstrap/", "--policy", str(policy_file),
            "--name", "RE:FORM project storage",
        ]))
        if not account.get("accessKey") or not account.get("secretKey"):
            raise SystemExit("MinIO did not return generated project credentials")
    password = secrets.token_hex(24)
    sql = "CREATE DATABASE reform_aifix CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;\n"
    for host in ("localhost", "127.0.0.1"):
        sql += (f"CREATE USER 'reform_aifix'@'{host}' IDENTIFIED BY '{password}';\n"
                f"GRANT ALL PRIVILEGES ON reform_aifix.* TO 'reform_aifix'@'{host}';\n")
    run(["mysql", "--batch"], sql.encode())
    environment = {
        **seed,
        "APP_BIND_ADDRESS": "127.0.0.1", "APP_PORT": "18090",
        "DB_HOST": "127.0.0.1", "DB_PORT": "3306", "DB_NAME": DATABASE,
        "DB_USERNAME": "reform_aifix", "DB_PASSWORD": password,
        "COOKIE_SECURE": "false",
        "WORKER_TOKEN": secrets.token_hex(32), "WORKER_ID": "cloud-cpu-01",
        "WORKER_API_URL": "http://127.0.0.1:18090", "WORKER_POLL_SECONDS": "2",
        "HARNESS_ENABLED": "false", "HARNESS_VISION_ENABLED": "false",
        "HARNESS_VISION_PROXY_SUPPORTED": "false", "HARNESS_TOKEN": secrets.token_hex(32),
        "HARNESS_ID": "cloud-planner-01", "HARNESS_API_URL": "http://127.0.0.1:18090",
        "HARNESS_PROVIDER": "deepseek", "DEEPSEEK_MODEL": "",
        "HARNESS_WEB_ENABLED": "true", "HARNESS_WEB_GATEWAY_URL": "http://127.0.0.1:18091",
        "HARNESS_CONSOLE_PORT": "18091", "HARNESS_NATIVE_PORT": "13081",
        "HARNESS_PUBLIC_ORIGIN": "http://106.75.139.179:3000",
        "HARNESS_TRACE_ROOT": str(BASE / "shared/harness-traces"),
        "AIFIX_ENV_FILE": str(PRIVATE), "S3_ENABLED": "true",
        "S3_ENDPOINT": "http://127.0.0.1:19000", "S3_REGION": "us-east-1",
        "S3_BUCKET": BUCKET, "S3_CREATE_BUCKET": "false",
        "S3_ACCESS_KEY": account["accessKey"], "S3_SECRET_KEY": account["secretKey"],
    }
    descriptor = os.open(PRIVATE, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w") as output:
        for name, value in environment.items():
            output.write(name + "=" + json.dumps(value, ensure_ascii=False) + "\n")
    import grp
    os.chown(PRIVATE, 0, grp.getgrnam("reform-aifix").gr_gid)
    PRIVATE.chmod(0o640)
    seed_path.unlink()
    print(json.dumps({"configured": True, "schema": DATABASE, "bucket": BUCKET,
                      "aiPlanningEnabled": False, "credentialsPrinted": False}))


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Create isolated local dev credentials. Reads passwords with masked input."""
import argparse
import getpass
import json
import os
from pathlib import Path
import secrets
import subprocess

ROOT = Path(__file__).resolve().parents[2]


def main(home=ROOT, argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--minio-container", default="")
    args = parser.parse_args(argv)
    private = home / ".env.local"
    if private.exists():
        print("Private configuration exists; retained without overwriting credentials.")
        return
    root_password = getpass.getpass("Local MySQL root password: ")
    user, password = "aifix_dev_" + secrets.token_hex(3), secrets.token_urlsafe(24)
    env = dict(os.environ, MYSQL_PWD=root_password)
    sql = ("CREATE DATABASE IF NOT EXISTS reform_aifix CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; "
           f"CREATE USER '{user}'@'localhost' IDENTIFIED BY '{password}'; "
           f"GRANT ALL PRIVILEGES ON reform_aifix.* TO '{user}'@'localhost';")
    result = subprocess.run(["mysql", "--protocol=TCP", "-h", "127.0.0.1", "-u", "root"],
                            input=sql, text=True, env=env, capture_output=True)
    if result.returncode:
        raise SystemExit("MySQL initialization failed; no configuration was written")
    values = {}
    for line in (home / ".env.example").read_text(encoding="utf-8-sig").splitlines():
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            values[key] = value
    values.update(DB_USERNAME=user, DB_PASSWORD=password,
                  APP_ADMIN_PASSWORD=secrets.token_urlsafe(18), WORKER_TOKEN=secrets.token_urlsafe(40), HARNESS_TOKEN=secrets.token_urlsafe(40))
    if args.minio_container:
        info = json.loads(subprocess.check_output(["docker", "inspect", args.minio_container], text=True))[0]
        container_env = dict(item.split("=", 1) for item in info["Config"].get("Env", []) if "=" in item)
        access = container_env.get("MINIO_ROOT_USER") or container_env.get("MINIO_ACCESS_KEY", "")
        secret = container_env.get("MINIO_ROOT_PASSWORD") or container_env.get("MINIO_SECRET_KEY", "")
        if access and secret:
            values.update(S3_ENABLED="true", S3_CREATE_BUCKET="true", S3_ACCESS_KEY=access, S3_SECRET_KEY=secret)
    with os.fdopen(os.open(private, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w", encoding="utf-8") as out:
        out.write("\n".join(key + "=" + json.dumps(value) for key, value in values.items()) + "\n")
    print("Dedicated database/account and private .env.local created (0600). Values are not printed.")


if __name__ == "__main__":
    main()

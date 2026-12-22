#!/usr/bin/env python3
"""Verify built service containers exclusively against a disposable restored database/bucket."""
import argparse
import json
from pathlib import Path
import secrets
import sys

from dev import ROOT, environment
from ops.backup import LABEL, RecoveryError, private_directory, private_write, rehearse

IMAGES = {name: "reform-aifix-" + name + ":pilot-20261206"
          for name in ("api", "worker", "harness", "web")}


def image_id(sandbox, name):
    value = sandbox.docker("image", "inspect", IMAGES[name], "--format", "{{.Id}}").decode().strip()
    if not value.startswith("sha256:"):
        raise RecoveryError("Build all four RE:FORM service images before container acceptance.")
    return value


def env_file(sandbox, name, values):
    directory = private_directory(sandbox.runtime / name)
    path = directory / ".env.local"
    for key, value in values.items():
        if "\n" in str(value) or "\r" in str(value) or "\x00" in str(value):
            raise RecoveryError("Operational configuration cannot contain line breaks.")
    private_write(path, "".join(f"{key}={value}\n" for key, value in values.items()).encode())
    return path


def smoke(sandbox, manifest):
    source = environment()
    if not source.get("APP_ADMIN_USERNAME") or not source.get("APP_ADMIN_PASSWORD"):
        raise RecoveryError("Private administrator configuration is required for restored-login acceptance.")
    worker_token, harness_token = secrets.token_urlsafe(40), secrets.token_urlsafe(40)
    images = {name: image_id(sandbox, name) for name in IMAGES}
    api_env = env_file(sandbox, "app-api", {
        "APP_BIND_ADDRESS": "0.0.0.0", "APP_PORT": "8080",
        "DB_HOST": sandbox.mysql_name, "DB_PORT": "3306", "DB_NAME": "reform_aifix",
        "DB_USERNAME": "root", "DB_PASSWORD": sandbox.mysql_password,
        "S3_ENABLED": "true", "S3_CREATE_BUCKET": "false",
        "S3_ENDPOINT": "http://" + sandbox.minio_name + ":9000",
        "S3_REGION": "us-east-1", "S3_BUCKET": "reform-aifix",
        "S3_ACCESS_KEY": sandbox.minio_user, "S3_SECRET_KEY": sandbox.minio_password,
        "APP_ADMIN_USERNAME": source["APP_ADMIN_USERNAME"],
        "APP_ADMIN_PASSWORD": source["APP_ADMIN_PASSWORD"],
        "WORKER_TOKEN": worker_token, "HARNESS_TOKEN": harness_token, "HARNESS_ENABLED": "true",
        # The isolated runner never calls a model. Registration/authentication alone is tested here.
        "HARNESS_PROVIDER": "proxy", "AI_PROXY_MODEL": "gpt-6.1-sol",
        "AI_PROXY_BASE_URL": "http://disabled.invalid/v1", "AI_PROXY_API_KEY": "unused-sandbox-provider",
    })
    runner_env = {
        "worker": env_file(sandbox, "app-worker", {
            "WORKER_API_URL": "http://api:8080", "WORKER_TOKEN": worker_token,
            "WORKER_ID": "sandbox-cpu-" + sandbox.id, "WORKER_POLL_SECONDS": "0.5",
        }),
        "harness": env_file(sandbox, "app-harness", {
            "HARNESS_API_URL": "http://api:8080", "HARNESS_TOKEN": harness_token,
            "HARNESS_ID": "sandbox-planner-" + sandbox.id, "HARNESS_PROVIDER": "proxy",
            "AI_PROXY_MODEL": "gpt-6.1-sol", "AI_PROXY_BASE_URL": "http://disabled.invalid/v1",
            "AI_PROXY_API_KEY": "unused-sandbox-provider",
        }),
    }
    for name in ("api", "worker", "harness", "web"):
        container = sandbox.prefix + "-app-" + name
        sandbox.containers.append(container)
        arguments = ["run", "-d", "--name", container, "--label", LABEL + "=" + sandbox.id,
                     "--network", sandbox.network, "--network-alias", name,
                     "--cap-drop", "ALL", "--security-opt", "no-new-privileges:true",
                     "--pids-limit", "192", "--memory", "768m", "--read-only",
                     "--tmpfs", "/tmp:rw,nosuid,size=384m"]
        if name == "web":
            # nginx listens on 80 inside its isolated network; publish no host port.
            arguments += ["--cap-add", "NET_BIND_SERVICE",
                          "--cap-add", "SETUID", "--cap-add", "SETGID", "--cap-add", "CHOWN",
                          "--tmpfs", "/var/cache/nginx:rw,nosuid,size=32m",
                          "--tmpfs", "/var/run:rw,nosuid,size=4m"]
        else:
            arguments += ["--env-file", str(api_env if name == "api" else runner_env[name])]
        sandbox.docker(*arguments, images[name])

    probe_env = env_file(sandbox, "app-probe", {
        "PROBE_USERNAME": source["APP_ADMIN_USERNAME"], "PROBE_PASSWORD": source["APP_ADMIN_PASSWORD"],
    })
    probe = sandbox.prefix + "-app-probe"
    sandbox.containers.append(probe)
    # The verifier uses no source mounts, Docker socket, or network outside the sandbox.
    output = sandbox.docker(
            "run", "--name", probe, "--label", LABEL + "=" + sandbox.id,
            "--network", sandbox.network, "--user", "10001:10001", "--read-only",
            "--pids-limit", "128", "--memory", "1g",
            "--cap-drop", "ALL", "--security-opt", "no-new-privileges:true",
            "--env-file", str(probe_env), "--tmpfs", "/tmp:rw,nosuid,size=32m",
            "--mount", f"type=bind,src={ROOT / 'backend/scripts/container_probe.py'},dst=/app/container_probe.py,readonly",
            "--entrypoint", "python", sandbox.images["opsHelper"], "/app/container_probe.py",
            timeout=240, allowed_returncodes=(0, 1),
        )
    result = json.loads(output.decode().strip().splitlines()[-1])
    if result.get("status") != "PASS":
        kind = str(result.get("errorType", "Unknown"))[:80]
        raise RecoveryError("Isolated service acceptance failed: " + kind)
    for name in ("api", "worker", "harness", "web"):
        state = sandbox.docker("inspect", sandbox.prefix + "-app-" + name,
                               "--format", "{{.State.Running}}").decode().strip()
        if state != "true":
            raise RecoveryError("A verified service container stopped unexpectedly.")
    return result | {"imageIds": images, "portsPublished": False, "sourceDatabaseChanged": False,
                     "sourceBucketChanged": False, "network": "internal",
                     "productionCredentialPolicyTested": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backup", type=Path)
    parser.add_argument("--report", type=Path, default=ROOT / ".run/six-hour-20261206/container-recovery-report.json")
    arguments = parser.parse_args()
    try:
        result = rehearse(arguments.backup, arguments.report, after_restore=smoke)
        print(json.dumps({"status": result["status"], "report": str(arguments.report),
                          "containerSmoke": result.get("containerSmoke"),
                          "sandboxCleaned": result.get("sandboxCleaned")}, ensure_ascii=False, indent=2))
    except RecoveryError as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()

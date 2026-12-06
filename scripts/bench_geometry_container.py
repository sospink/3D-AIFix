#!/usr/bin/env python3
"""Actual isolated Worker-image geometry checks under a 768MiB cgroup limit.

No API, DB, S3, provider credentials, network, Docker socket, user models or
experimental baselines are available inside the test containers. Only the two
benchmark scripts are mounted read-only. Synthetic input/output lives in tmpfs.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import uuid


ROOT = Path(__file__).resolve().parents[1]
IMAGE = "reform-aifix-worker:pilot-20261206"
OWNER_LABEL = "com.reform.acceptance"
OWNER_VALUE = "geometry-resource-20261206"
RUN_LABEL = "com.reform.acceptance.run"
MEMORY_BYTES = 768 * 1024 * 1024
DEFAULT_CASES = [
    "grid-500k", "vertex-limit-1m", "opposed-duplicate",
    "reject-face-count", "reject-vertex-count", "reject-byte-limit",
]


def read_text(path):
    try:
        return Path(path).read_text().strip()
    except OSError:
        return None


def cgroup_memory():
    maximum = read_text("/sys/fs/cgroup/memory.max")
    if maximum is not None:
        events = {}
        for line in (read_text("/sys/fs/cgroup/memory.events") or "").splitlines():
            key, value = line.split()
            events[key] = int(value)
        return {
            "version": 2, "memoryMaxBytes": int(maximum) if maximum != "max" else maximum,
            "memoryPeakBytes": int(read_text("/sys/fs/cgroup/memory.peak") or "0"),
            "memoryCurrentBytes": int(read_text("/sys/fs/cgroup/memory.current") or "0"),
            "swapMaxBytes": read_text("/sys/fs/cgroup/memory.swap.max"), "events": events,
        }
    limit = read_text("/sys/fs/cgroup/memory/memory.limit_in_bytes")
    return {
        "version": 1, "memoryMaxBytes": int(limit) if limit is not None else None,
        "memoryPeakBytes": int(read_text("/sys/fs/cgroup/memory/memory.max_usage_in_bytes") or "0"),
        "failCount": int(read_text("/sys/fs/cgroup/memory/memory.failcnt") or "0"),
    }


def benchmark_module():
    path = Path(__file__).with_name("bench_geometry.py")
    spec = importlib.util.spec_from_file_location("reform_geometry_benchmark", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def inside(args):
    """Parent remains inside the same constrained cgroup as each measured child."""
    bench = benchmark_module()
    case = args.case
    folder = Path("/tmp/reform-benchmark") / case
    folder.mkdir(parents=True, exist_ok=True)
    if args.inside_generate:
        bench.generate_case(case, folder)
        return 0
    if args.inside_measure:
        return bench.measure_case(case, folder, 256)
    report = {
        "case": case, "synthetic": True, "containerCgroupTested": True,
        "memoryBudgetBytes": MEMORY_BYTES, "networkAvailable": False,
        "cgroupBefore": cgroup_memory(), "status": "RUNNING",
    }
    if report["cgroupBefore"]["memoryMaxBytes"] != MEMORY_BYTES:
        report.update(status="FAIL", errorCode="CGROUP_MEMORY_LIMIT_NOT_EFFECTIVE")
        print(json.dumps(report))
        return 1
    # No business environment is inherited even if a future image adds defaults.
    env = {key: os.environ[key] for key in ("PATH", "LANG", "LC_ALL") if key in os.environ}
    env.update(OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1", HOME="/tmp")
    started = time.monotonic()
    for stage, flag in (("generate", "--inside-generate"), ("measure", "--inside-measure")):
        with (folder / f"{stage}.log").open("wb") as log:
            try:
                child = subprocess.run(
                    [sys.executable, str(Path(__file__).resolve()), flag, "--case", case],
                    env=env, cwd="/tmp", stdout=log, stderr=subprocess.STDOUT, timeout=args.timeout,
                )
            except subprocess.TimeoutExpired:
                report.update(status="TIMEOUT", failedStage=stage)
                break
        if child.returncode:
            report.update(status="CHILD_FAILED", failedStage=stage, exitCode=child.returncode)
            break
    else:
        result = json.loads((folder / "result.json").read_text())
        report.update(status=result["status"], measured=result)
    report.update(cgroupAfter=cgroup_memory(), elapsedSeconds=time.monotonic() - started)
    if report["cgroupAfter"].get("events", {}).get("oom_kill", 0):
        report["status"] = "CGROUP_OOM_KILL"
    if report["cgroupAfter"]["memoryPeakBytes"] > MEMORY_BYTES:
        report["status"] = "CGROUP_PEAK_EXCEEDS_LIMIT"
    print(json.dumps(report, ensure_ascii=False))
    return 0 if report["status"] in ("PASS", "EXPECTED_REJECTION") else 1


def docker_json(*arguments):
    return json.loads(subprocess.check_output(["docker", *arguments], text=True))


def cleanup_owned(container_id, run_id):
    """An explicit id plus two exact labels protect all unrelated containers."""
    try:
        inspected = docker_json("container", "inspect", container_id)[0]
    except subprocess.CalledProcessError:
        return
    labels = inspected["Config"].get("Labels") or {}
    if labels.get(OWNER_LABEL) != OWNER_VALUE or labels.get(RUN_LABEL) != run_id:
        raise RuntimeError("Refusing to remove a container without this run's owner labels")
    subprocess.run(["docker", "rm", "-f", container_id], check=True,
                   stdout=subprocess.DEVNULL)


def host(args):
    run_id = uuid.uuid4().hex[:10]
    output = ROOT / ".run/performance-20261206" / (
        "container-" + time.strftime("%Y%m%d-%H%M%S") + "-" + run_id)
    output.mkdir(parents=True)
    if args.build:
        with (output / "build.log").open("wb") as log:
            result = subprocess.run([
                "docker", "build", "--file", "services/worker/Dockerfile",
                "--tag", IMAGE, ".",
            ], cwd=ROOT, stdout=log, stderr=subprocess.STDOUT)
        if result.returncode:
            (output / "report.json").write_text(json.dumps({
                "status": "BUILD_FAILED", "exitCode": result.returncode, "image": IMAGE,
            }, indent=2))
            print("Worker image build failed; evidence: " + str(output / "build.log"))
            return 1
    image = docker_json("image", "inspect", IMAGE)[0]
    report = {
        "source": "ACTUAL_WORKER_IMAGE_CGROUP_SYNTHETIC_RESOURCE_TEST", "runId": run_id,
        "image": IMAGE, "imageId": image["Id"], "architecture": image["Architecture"],
        "memoryBudgetBytes": MEMORY_BYTES, "tmpfsLimitMiB": 512, "cpus": 1,
        "synthetic": True, "modelCallsMade": False, "network": "none",
        "credentialsPassed": False, "scanAccuracyTested": False, "browserFpsTested": False,
        "cases": [], "status": "RUNNING",
    }
    for case in args.cases:
        name = f"reform-geometry-bench-{run_id}-{case}"
        command = [
            "docker", "create", "--name", name,
            "--label", OWNER_LABEL + "=" + OWNER_VALUE,
            "--label", RUN_LABEL + "=" + run_id,
            "--network", "none", "--read-only",
            "--memory", str(MEMORY_BYTES), "--memory-swap", str(MEMORY_BYTES),
            "--cpus", "1", "--pids-limit", "64", "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges:true", "--user", "10001:10001",
            "--tmpfs", "/tmp:rw,nosuid,nodev,size=512m,mode=1777",
            "--mount", f"type=bind,source={Path(__file__).resolve()},"
                       "target=/opt/bench_geometry_container.py,readonly",
            "--mount", f"type=bind,source={ROOT / 'scripts/bench_geometry.py'},"
                       "target=/opt/bench_geometry.py,readonly",
            IMAGE, "python", "/opt/bench_geometry_container.py", "--inside",
            "--case", case, "--timeout", str(args.timeout),
        ]
        container_id = subprocess.check_output(command, text=True).strip()
        try:
            try:
                result = subprocess.run(
                    ["docker", "start", "--attach", container_id], capture_output=True, text=True,
                    timeout=args.timeout * 2 + 15,
                )
                lines = result.stdout.splitlines()
                row = json.loads(lines[-1]) if lines else {
                    "case": case, "status": "NO_CONTAINER_RESULT"}
                if result.stderr:
                    (output / f"{case}.stderr.log").write_text(result.stderr)
            except (subprocess.TimeoutExpired, ValueError) as error:
                row = {"case": case, "status": type(error).__name__}
            inspected = docker_json("container", "inspect", container_id)[0]
            config, state = inspected["HostConfig"], inspected["State"]
            env_names = [value.split("=", 1)[0] for value in inspected["Config"]["Env"]]
            row.update(
                containerId=container_id, dockerState=state,
                effectiveHostConfig={
                    key: config.get(key) for key in (
                        "Memory", "MemorySwap", "NanoCpus", "PidsLimit", "NetworkMode",
                        "ReadonlyRootfs", "CapDrop", "SecurityOpt", "Tmpfs",
                    )
                },
                environmentNames=env_names,
            )
            if state.get("OOMKilled"):
                row["status"] = "DOCKER_OOM_KILLED"
            if config["Memory"] != MEMORY_BYTES or config["NetworkMode"] != "none":
                row["status"] = "ISOLATION_NOT_EFFECTIVE"
            if any(name.startswith(("DB_", "S3_", "AI_PROXY_", "DEEPSEEK_", "HARNESS_"))
                   or name in ("WORKER_TOKEN", "UIX_MCP_TOKEN") for name in env_names):
                row["status"] = "UNEXPECTED_CREDENTIAL_ENVIRONMENT"
            report["cases"].append(row)
            print(f"{case}: {row['status']}", flush=True)
        finally:
            cleanup_owned(container_id, run_id)
        (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
    report["status"] = "PASS" if all(row["status"] in ("PASS", "EXPECTED_REJECTION")
                                    for row in report["cases"]) else "LIMITATION_FOUND"
    report["finishedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    (output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(output / "report.json", flush=True)
    return 0 if report["status"] == "PASS" else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build", action="store_true",
                        help="Build the fixed Worker Dockerfile into the shared pilot tag first.")
    parser.add_argument("--cases", nargs="+", default=DEFAULT_CASES)
    parser.add_argument("--timeout", type=float, default=120)
    parser.add_argument("--inside", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--inside-generate", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--inside-measure", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--case", help=argparse.SUPPRESS)
    args = parser.parse_args()
    bench = benchmark_module()
    if any(name not in bench.CASES for name in args.cases) or (
            args.case and args.case not in bench.CASES):
        parser.error("Unknown synthetic benchmark case")
    if args.inside or args.inside_generate or args.inside_measure:
        if not args.case:
            parser.error("Child mode requires a case")
        return inside(args)
    if args.timeout <= 0:
        parser.error("Timeout must be positive")
    return host(args)


if __name__ == "__main__":
    raise SystemExit(main())

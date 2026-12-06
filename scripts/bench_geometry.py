#!/usr/bin/env python3
"""Reproducible synthetic geometry resource checks, without HTTP or model calls.

Run with the Worker's Python or let the coordinator select its existing venv:
  python3 scripts/bench_geometry.py
  python3 scripts/bench_geometry.py --cases grid-10k grid-100k

Inputs/artifacts are generated only below the chosen .run output directory.
Each measurement uses a fresh single-threaded process. RSS is process RSS,
not a Docker/cgroup memory acceptance result and not browser frame rate.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import resource
import signal
import subprocess
import sys
import time


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT / ".run/performance-20261206"
DEFAULT_PYTHON = ROOT / "services/worker/.venv/bin/python"
CASES = {
    "grid-10k": {"kind": "grid", "nx": 100, "ny": 50},
    "grid-100k": {"kind": "grid", "nx": 250, "ny": 200},
    "grid-400k": {"kind": "grid", "nx": 500, "ny": 400},
    "grid-500k": {"kind": "grid", "nx": 500, "ny": 500},
    "vertex-limit-1m": {"kind": "disjoint", "triangles": 333_333, "unused": 1},
    "opposed-duplicate": {"kind": "grid", "nx": 100, "ny": 50, "duplicatePair": True},
    "reject-face-count": {"kind": "reject", "reason": "MODEL_COMPLEXITY_LIMIT",
                          "faceCount": 500_001, "vertexCount": 3},
    "reject-vertex-count": {"kind": "reject", "reason": "MODEL_COMPLEXITY_LIMIT",
                            "faceCount": 1, "vertexCount": 1_000_001},
    "reject-byte-limit": {"kind": "reject-bytes", "reason": "EMPTY_OR_OVERSIZED_MODEL"},
}


def write_json(path, value):
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(value, indent=2, ensure_ascii=False))
    temporary.replace(path)


def digest(path):
    value = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def measured_rss():
    raw = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    # getrusage is bytes on Darwin, KiB on Linux. Preserve the raw value/unit.
    unit = "bytes" if sys.platform == "darwin" else "KiB"
    return {"raw": raw, "rawUnit": unit,
            "bytes": int(raw if sys.platform == "darwin" else raw * 1024)}


def generate_case(name, folder):
    """Run separately so generated-array memory does not contaminate load peak."""
    import numpy as np

    config = CASES[name]
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / "synthetic-input.ply"
    if config["kind"] == "reject-bytes":
        with target.open("wb") as stream:
            stream.truncate(100 * 1024 * 1024 + 1)
        metadata = {"synthetic": True, "parameters": config, "format": "ply",
                    "expectedError": config["reason"]}
    elif config["kind"] == "reject":
        target.write_text(
            "ply\nformat binary_little_endian 1.0\n"
            f"element vertex {config['vertexCount']}\n"
            "property double x\nproperty double y\nproperty double z\n"
            f"element face {config['faceCount']}\n"
            "property list uchar uint vertex_indices\nend_header\n"
        )
        metadata = {"synthetic": True, "parameters": config, "format": "ply",
                    "expectedError": config["reason"]}
    else:
        if config["kind"] == "grid":
            nx, ny = config["nx"], config["ny"]
            yy, xx = np.meshgrid(np.linspace(-2, 6, ny + 1),
                                 np.linspace(1, 11, nx + 1), indexing="ij")
            vertices = np.column_stack((xx.reshape(-1), yy.reshape(-1),
                                        np.full(xx.size, .25)))
            ids = np.arange((nx + 1) * (ny + 1), dtype=np.uint32).reshape(ny + 1, nx + 1)
            a, b = ids[:-1, :-1].reshape(-1), ids[:-1, 1:].reshape(-1)
            c, d = ids[1:, 1:].reshape(-1), ids[1:, :-1].reshape(-1)
            faces = np.empty((nx * ny * 2, 3), dtype=np.uint32)
            faces[::2] = np.column_stack((a, b, c))
            faces[1::2] = np.column_stack((a, c, d))
            expected = {"vertexCount": len(vertices), "faceCount": len(faces),
                        "boundaryEdgeCount": 2 * (nx + ny), "dimensionsMm": [100, 0, 80],
                        "boundsMinMm": [10, 2.5, -60], "boundsMaxMm": [110, 2.5, 20],
                        "connectedComponents": 1, "duplicateFaceCount": 0,
                        "automaticRepairBlocked": False}
            if config.get("duplicatePair"):
                offset = len(vertices)
                # A reverse duplicate pair has consistent winding and no
                # non-manifold edges; the explicit duplicate gate must catch it.
                vertices = np.vstack((vertices, [[12, 0, .25], [12.1, 0, .25],
                                                 [12, .1, .25]]))
                faces = np.vstack((faces, [[offset, offset + 1, offset + 2],
                                          [offset, offset + 2, offset + 1]])).astype(np.uint32)
                expected.update(vertexCount=len(vertices), faceCount=len(faces),
                                dimensionsMm=[111, 0, 80], connectedComponents=2,
                                boundsMaxMm=[121, 2.5, 20],
                                duplicateFaceCount=1, automaticRepairBlocked=True)
        else:
            count = config["triangles"]
            index = np.arange(count)
            x, y = 1 + (index % 580) * .01, -2 + (index // 580) * .01
            vertices = np.empty((count * 3 + config["unused"], 3))
            vertices[0:count * 3:3] = np.column_stack((x, y, np.full(count, .25)))
            vertices[1:count * 3:3] = np.column_stack((x + .003, y, np.full(count, .25)))
            vertices[2:count * 3:3] = np.column_stack((x, y + .003, np.full(count, .25)))
            vertices[count * 3:] = [[0, 0, .25]]
            faces = np.arange(count * 3, dtype=np.uint32).reshape(count, 3)
            spans = np.ptp(vertices, axis=0)
            expected = {"vertexCount": len(vertices), "faceCount": len(faces),
                        "boundaryEdgeCount": count * 3,
                        "dimensionsMm": [float(spans[0] * 10), float(spans[2] * 10),
                                         float(spans[1] * 10)],
                        "connectedComponents": count, "duplicateFaceCount": 0,
                        "unusedVertexCount": config["unused"],
                        # Boundary visualization is intentionally bounded; no
                        # candidate is silently invented for this fragmented mesh.
                        "automaticRepairBlocked": False, "repairable": False}
        header = (
            "ply\nformat binary_little_endian 1.0\n"
            "comment REFORM resource benchmark; synthetic; centimetres; Z-up\n"
            f"element vertex {len(vertices)}\n"
            "property double x\nproperty double y\nproperty double z\n"
            f"element face {len(faces)}\nproperty list uchar uint vertex_indices\nend_header\n"
        ).encode()
        packed_faces = np.empty(len(faces), dtype=[("count", "u1"), ("indices", "<u4", (3,))])
        packed_faces["count"] = 3
        packed_faces["indices"] = faces
        with target.open("wb") as stream:
            stream.write(header)
            np.asarray(vertices, dtype="<f8").tofile(stream)
            packed_faces.tofile(stream)
        metadata = {"synthetic": True, "parameters": config, "format": "ply",
                    "units": "cm", "upAxis": "Z", "expected": expected}
    metadata.update(inputBytes=target.stat().st_size, inputSha256=digest(target))
    write_json(folder / "input.json", metadata)


def measure_case(name, folder, output_limit_mib, profile_analysis=False):
    # Use exactly the same bounded operations as analyze_file, separated for
    # measured stage durations. This process has no HTTP client or credentials.
    import numpy as np
    from aifix_worker.geometry.pipeline import (
        ALGORITHM_VERSION, MAX_FACES, MAX_INPUT_BYTES, MAX_VERTICES, analyze, load_mesh,
    )

    resource.setrlimit(resource.RLIMIT_CPU, (110, 115))
    resource.setrlimit(resource.RLIMIT_FSIZE,
                       (output_limit_mib * 1024 * 1024, output_limit_mib * 1024 * 1024))
    started = time.monotonic()
    metadata = json.loads((folder / "input.json").read_text())
    stages = {}
    report = {"case": name, "synthetic": True, "status": "RUNNING",
              "algorithmVersion": ALGORITHM_VERSION, "stagesSeconds": stages,
              "configuredLimits": {"maxInputBytes": MAX_INPUT_BYTES,
                                   "maxFaces": MAX_FACES, "maxVertices": MAX_VERTICES},
              "input": metadata, "containerCgroupTested": False,
              "analysisProfilingEnabled": profile_analysis,
              "scanAccuracyTested": False, "browserFpsTested": False}
    checkpoint = time.monotonic()
    raw = (folder / "synthetic-input.ply").read_bytes()
    stages["read"] = time.monotonic() - checkpoint
    try:
        checkpoint = time.monotonic()
        mesh, source = load_mesh(raw, "ply", "cm", "Z")
        stages["loadAndNormalize"] = time.monotonic() - checkpoint
        if "expectedError" in metadata:
            raise AssertionError("Expected resource preflight rejection was not raised")
        checkpoint = time.monotonic()
        if profile_analysis:
            import cProfile
            import pstats
            profiler = cProfile.Profile()
            analysis = profiler.runcall(analyze, mesh, "synthetic-" + name, source)
            profiler.dump_stats(folder / "analysis.pstats")
            with (folder / "analysis-profile.txt").open("w") as output:
                pstats.Stats(profiler, stream=output).sort_stats("cumulative").print_stats(30)
        else:
            analysis = analyze(mesh, "synthetic-" + name, source)
        stages["analysis"] = time.monotonic() - checkpoint
        expected = metadata["expected"]
        for key in ("vertexCount", "faceCount", "boundaryEdgeCount", "connectedComponents"):
            if analysis[key] != expected[key]:
                raise AssertionError(f"{key} did not match generated geometry")
        if not np.allclose(analysis["bounds"]["dimensions"], expected["dimensionsMm"], atol=1e-8):
            raise AssertionError("Unit/up-axis normalization mismatch")
        for field, expected_key in (("min", "boundsMinMm"), ("max", "boundsMaxMm")):
            if expected_key in expected and not np.allclose(
                    analysis["bounds"][field], expected[expected_key], atol=1e-8):
                raise AssertionError("Translated unit/up-axis bounds mismatch")
        if source["sha256"] != metadata["inputSha256"]:
            raise AssertionError("Source bytes did not match generated input hash")
        if not np.all(np.isfinite(mesh.vertices)):
            raise AssertionError("Normalized geometry was not finite")
        if analysis["inputQuality"]["duplicateFaceCount"] != expected["duplicateFaceCount"]:
            raise AssertionError("Duplicate-face measurement mismatch")
        if "unusedVertexCount" in expected and (
                analysis["inputQuality"]["unusedVertexCount"] != expected["unusedVertexCount"]):
            raise AssertionError("Unused-vertex preservation mismatch")
        if bool(analysis["automaticRepairBlockers"]) != expected["automaticRepairBlocked"]:
            raise AssertionError("Automatic topology gate mismatch")
        if "repairable" in expected and analysis["repairable"] != expected["repairable"]:
            raise AssertionError("Fragmented-input repair eligibility mismatch")
        artifacts = {}
        for role, filename, write in (
            ("canonical", "canonical.obj", mesh.write_obj),
            ("preview", "preview.glb", mesh.write_glb),
        ):
            checkpoint = time.monotonic()
            target = folder / filename
            write(target)
            stages["write" + role.title()] = time.monotonic() - checkpoint
            artifacts[role] = {"bytes": target.stat().st_size, "sha256": digest(target)}
            if artifacts[role]["bytes"] <= 0:
                raise AssertionError("Empty geometry artifact")
        checkpoint = time.monotonic()
        with (folder / "canonical.obj").open() as stream:
            output_vertices = output_faces = 0
            for line in stream:
                output_vertices += line.startswith("v ")
                output_faces += line.startswith("f ")
        if (output_vertices, output_faces) != (len(mesh.vertices), len(mesh.faces)):
            raise AssertionError("Exported canonical geometry counts mismatch")
        with (folder / "preview.glb").open("rb") as stream:
            import struct
            magic, version, size, json_size, kind = struct.unpack("<IIIII", stream.read(20))
            if (magic, version, kind) != (0x46546C67, 2, 0x4E4F534A):
                raise AssertionError("Exported preview is not GLB 2.0")
            if size != artifacts["preview"]["bytes"]:
                raise AssertionError("Exported GLB byte length mismatch")
            glb = json.loads(stream.read(json_size))
        primitives = glb["meshes"][0]["primitives"]
        positions = glb["accessors"][primitives[0]["attributes"]["POSITION"]]
        output_indices = sum(glb["accessors"][primitive["indices"]]["count"]
                             for primitive in primitives)
        if positions["count"] != len(mesh.vertices) or output_indices != len(mesh.faces) * 3:
            raise AssertionError("Exported preview accessor counts mismatch")
        if not np.allclose(positions["min"], mesh.vertices.min(axis=0) * .001, atol=1e-6):
            raise AssertionError("Exported preview units/coordinate minimum mismatch")
        if not np.allclose(positions["max"], mesh.vertices.max(axis=0) * .001, atol=1e-6):
            raise AssertionError("Exported preview units/coordinate maximum mismatch")
        stages["verifyExports"] = time.monotonic() - checkpoint
        checkpoint = time.monotonic()
        write_json(folder / "analysis.json", analysis)
        stages["writeReport"] = time.monotonic() - checkpoint
        artifacts["report"] = {"bytes": (folder / "analysis.json").stat().st_size,
                               "sha256": digest(folder / "analysis.json")}
        report.update(status="PASS", artifacts=artifacts,
                      measuredGeometry={key: analysis[key] for key in (
                          "vertexCount", "faceCount", "boundaryEdgeCount", "connectedComponents",
                          "inconsistentWindingEdgeCount")},
                      inputQuality=analysis["inputQuality"],
                      automaticRepairBlockers=analysis["automaticRepairBlockers"],
                      repairable=analysis["repairable"], bounds=analysis["bounds"],
                      warnings=analysis["warnings"])
    except ValueError as error:
        code = str(error)
        if code == metadata.get("expectedError"):
            report.update(status="EXPECTED_REJECTION", errorCode=code)
        else:
            report.update(status="FAIL", errorCode=code)
    except Exception as error:
        report.update(status="FAIL", errorType=type(error).__name__, message=str(error)[:300])
    report.update(elapsedSeconds=time.monotonic() - started, peakRss=measured_rss())
    write_json(folder / "result.json", report)
    return 0 if report["status"] in ("PASS", "EXPECTED_REJECTION") else 1


def current_rss(pid):
    try:
        result = subprocess.run(["ps", "-o", "rss=", "-p", str(pid)], text=True,
                                capture_output=True, timeout=2)
        return int(result.stdout.strip()) * 1024 if result.returncode == 0 else None
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None


def run_child(command, folder, timeout, memory_mib=None):
    env = {name: os.environ[name] for name in ("PATH", "LANG", "LC_ALL", "TMPDIR")
           if name in os.environ}
    env.update(OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1")
    started = time.monotonic()
    reason, peak = None, 0
    label = "generation" if "--generate" in command else "processing"
    with (folder / f"{label}.log").open("wb") as log:
        child = subprocess.Popen(command, env=env, cwd=ROOT, stdout=log,
                                 stderr=subprocess.STDOUT, start_new_session=True)
        while child.poll() is None:
            rss = current_rss(child.pid)
            if rss is not None:
                peak = max(peak, rss)
            if memory_mib and peak > memory_mib * 1024 * 1024:
                reason = "PEAK_RSS_MEMORY_BUDGET_EXCEEDED"
            elif time.monotonic() - started > timeout:
                reason = "WALL_CLOCK_TIMEOUT"
            if reason:
                os.killpg(child.pid, signal.SIGKILL)
                break
            time.sleep(.15)
        code = child.wait()
    return {"exitCode": code, "terminationReason": reason,
            "sampledPeakRssBytes": peak, "wallClockSeconds": time.monotonic() - started}


def coordinate(args):
    output = args.output.resolve()
    if output != DEFAULT_OUTPUT and DEFAULT_OUTPUT not in output.parents:
        raise SystemExit("Output must stay inside .run/performance-20261206")
    if output.exists() and any(output.iterdir()):
        # Each run is isolated; never overwrite a prior evidence baseline.
        output /= time.strftime("%Y%m%d-%H%M%S") + "-" + str(os.getpid())
    output.mkdir(parents=True, exist_ok=True)
    report = {"source": "SYNTHETIC_GEOMETRY_RESOURCE_BENCHMARK", "synthetic": True,
              "startedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
              "platform": platform.platform(), "python": str(args.python),
              "timeoutSecondsPerCase": args.timeout, "memoryBudgetMiB": args.memory_mib,
              "processRssOnly": True, "containerCgroupTested": False,
              "modelCallsMade": False, "hardwareScansUsed": False, "cases": []}
    script = Path(__file__).resolve()
    for name in args.cases:
        folder = output / name
        folder.mkdir()
        generate = run_child([str(args.python), str(script), "--generate", name,
                              "--output", str(folder)], folder, args.timeout, args.memory_mib)
        if generate["exitCode"] != 0:
            row = {"case": name, "status": "GENERATION_FAILED", "process": generate}
        else:
            command = [str(args.python), str(script), "--measure", name, "--output", str(folder)]
            if args.profile_analysis:
                command.append("--profile-analysis")
            process = run_child(command, folder, args.timeout, args.memory_mib)
            result_path = folder / "result.json"
            row = json.loads(result_path.read_text()) if result_path.exists() else {
                "case": name, "status": "TERMINATED_WITHOUT_RESULT"}
            row["process"] = process
            peak = max(process["sampledPeakRssBytes"], row.get("peakRss", {}).get("bytes", 0))
            row["withinProcessMemoryBudget"] = peak <= args.memory_mib * 1024 * 1024
            if process["terminationReason"] or not row["withinProcessMemoryBudget"]:
                row["status"] = "RESOURCE_BUDGET_EXCEEDED"
        report["cases"].append(row)
        write_json(output / "report.json", report)
        print(f"{name}: {row['status']}", flush=True)
    report["finishedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    report["status"] = "PASS" if all(row["status"] in ("PASS", "EXPECTED_REJECTION")
                                    for row in report["cases"]) else "LIMITATION_FOUND"
    write_json(output / "report.json", report)
    print(output / "report.json", flush=True)
    return 0 if report["status"] == "PASS" else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--python", type=Path, default=DEFAULT_PYTHON)
    parser.add_argument("--cases", nargs="+", choices=tuple(CASES), default=list(CASES))
    parser.add_argument("--timeout", type=float, default=120)
    parser.add_argument("--memory-mib", type=int, default=768)
    parser.add_argument("--profile-analysis", action="store_true",
                        help="Profile analysis only; flagged separately from uninstrumented timing.")
    parser.add_argument("--generate", choices=tuple(CASES), help=argparse.SUPPRESS)
    parser.add_argument("--measure", choices=tuple(CASES), help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.generate or args.measure:
        # Private child mode is also constrained to the evidence tree.
        output = args.output.resolve()
        if DEFAULT_OUTPUT not in output.parents:
            parser.error("Child output must stay inside the performance evidence tree")
        if args.generate:
            generate_case(args.generate, output)
            return 0
        return measure_case(args.measure, output, 256, args.profile_analysis)
    if args.timeout <= 0 or args.memory_mib < 128:
        parser.error("Timeout must be positive and memory budget at least 128MiB")
    return coordinate(args)


if __name__ == "__main__":
    raise SystemExit(main())

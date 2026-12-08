"""Independent post-hoc evaluation; this module cannot generate or modify a mesh."""
import argparse
import hashlib
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree
import trimesh

from .config import DemoError, read_json, write_json
from .evaluate import distances, load_mesh


def evaluate(source, candidate, truth, missing, reconstruction_report):
    report = read_json(reconstruction_report)
    expected = report.get("candidateSha256")
    actual = hashlib.sha256(candidate.read_bytes()).hexdigest()
    if not expected or expected != actual:
        raise DemoError("需要先冻结重建产物摘要，再独立读取真值评估")
    original, result = load_mesh(source), load_mesh(candidate)
    complete, absent = load_mesh(truth), load_mesh(missing)
    sample, _ = trimesh.sample.sample_surface(absent, 2048, seed=42)
    full_sample, _ = trimesh.sample.sample_surface(complete, 2048, seed=43)
    result_sample, _ = trimesh.sample.sample_surface(result, 2048, seed=44)
    observed = original.vertices[np.linspace(0, len(original.vertices) - 1,
                                            min(2048, len(original.vertices)), dtype=int)]
    vertex_delta, _ = cKDTree(result.vertices).query(original.vertices, workers=1)
    missing_distance, observed_distance = distances(sample, result), distances(observed, result)
    checks = report["checks"] | {
        "missingSurfaceP95Within025mm": missing_distance["p95Mm"] <= .25,
        "exportedObservedVerticesPreserved": float(vertex_delta.max() * 1000) <= 1e-9,
    }
    evaluation = {
        "method": report["method"], "source": "INDEPENDENT_POSTHOC_SYNTHETIC_EVALUATION",
        "candidateSha256": actual, "inputSha256": hashlib.sha256(source.read_bytes()).hexdigest(),
        "groundTruthUsedDuringReconstruction": False,
        "coordinates": "RAW_COORDINATES_NO_ALIGNMENT_NO_RESCALING",
        "missingSurface": missing_distance, "fullTruthSurface": distances(full_sample, result),
        "candidateToTruthSurface": distances(result_sample, complete),
        "observedSurface": observed_distance,
        "observedVertexNearestMaxMm": float(vertex_delta.max() * 1000),
        "outputToInputExtentRatio": (result.extents / original.extents).tolist(),
        "outputToTruthExtentRatio": (result.extents / complete.extents).tolist(),
        "checks": checks,
        "verdict": "SYNTHETIC_EXPERIMENT_PASSED" if all(checks.values()) else "NOT_ACCEPTED",
        "limitations": report["limitations"] + [
            "仅这一组合成环向规则样件；不代表真实扫描或任意非对称物品效果",
            "事后真值指标仅用于评价，不用于选择频率、拟合或调整本次补片",
        ],
    }
    write_json(candidate.parent / "experimental-local-evaluation.json", evaluation)
    return evaluation


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("input", "candidate", "truth", "missing", "report"):
        parser.add_argument("--" + name, type=Path, required=True)
    args = parser.parse_args()
    result = evaluate(args.input, args.candidate, args.truth, args.missing, args.report)
    print({key: result[key] for key in ("verdict", "missingSurface", "observedSurface",
                                      "observedVertexNearestMaxMm", "outputToInputExtentRatio")})

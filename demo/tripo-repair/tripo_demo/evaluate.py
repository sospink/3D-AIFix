from pathlib import Path
import hashlib

import numpy as np
from scipy.spatial import cKDTree
import trimesh

from .config import DemoError, read_json, write_json
from .workflow import save


def load_mesh(path):
    scene = trimesh.load(path, force="scene", process=False)
    if not isinstance(scene, trimesh.Scene) or not scene.geometry:
        raise DemoError("产物没有可评估的三角网格")
    # Scene transforms are applied; evaluating raw geometry objects would lose units/placement.
    mesh = scene.to_mesh()
    if len(mesh.faces) > 2_000_000:
        raise DemoError("产物超过验证计算预算，需另行评估，不能视为通过")
    if not np.isfinite(mesh.vertices).all():
        raise DemoError("产物包含非法顶点")
    return mesh


def topology(mesh):
    counts = np.bincount(mesh.edges_unique_inverse)
    return {"vertices": len(mesh.vertices), "faces": len(mesh.faces),
            "boundaryEdges": int(np.sum(counts == 1)),
            "nonManifoldEdges": int(np.sum(counts > 2)),
            "watertight": bool(mesh.is_watertight),
            "consistentWinding": bool(mesh.is_winding_consistent),
            "boundsMetres": mesh.bounds.tolist()}


def distances(points, target):
    _, values, _ = trimesh.proximity.closest_point(target, points)
    return {"p95Mm": float(np.percentile(values, 95) * 1000),
            "maxMm": float(values.max() * 1000), "meanMm": float(values.mean() * 1000)}


def evaluate(folder: Path):
    state = read_json(folder / "state.private.json")
    if state["stages"].get("completion", {}).get("status") != "SUCCEEDED":
        raise DemoError("云端补全任务尚未成功")
    source = load_mesh(folder / "input.glb")
    segmented = load_mesh(folder / "segmented.glb")
    candidate = load_mesh(folder / "completed.glb")
    has_truth = (folder / "ground-truth.glb").is_file() and (folder / "missing-truth.glb").is_file()
    # Deterministic samples; no alignment/rescaling against the answer before acceptance.
    observed = source.vertices[np.linspace(0, len(source.vertices) - 1,
                                          min(2048, len(source.vertices)), dtype=int)]
    observed_surface = distances(observed, candidate)
    missing_surface = truth_surface = None
    if has_truth:
        truth = load_mesh(folder / "ground-truth.glb")
        missing = load_mesh(folder / "missing-truth.glb")
        missing_points, _ = trimesh.sample.sample_surface(missing, 2048, seed=42)
        all_truth, _ = trimesh.sample.sample_surface(truth, 2048, seed=43)
        missing_surface = distances(missing_points, candidate)
        truth_surface = distances(all_truth, candidate)
    vertex_delta, _ = cKDTree(candidate.vertices).query(source.vertices, workers=1)
    bounds_ratio = np.divide(candidate.extents, source.extents,
                             out=np.zeros(3), where=source.extents != 0).tolist()
    acceptance = state["baselineAcceptance"]
    checks = {
        "missingSurfaceP95": missing_surface["p95Mm"] <= acceptance["missing_surface_p95_mm"] if has_truth else None,
        "observedVerticesPreserved": float(vertex_delta.max() * 1000) <= acceptance["preserved_vertices_max_delta_mm"],
        "watertight": bool(candidate.is_watertight) if acceptance["watertight"] else True,
        "noAddedNonManifoldEdges": topology(candidate)["nonManifoldEdges"] <= topology(source)["nonManifoldEdges"],
    }
    report = {
        "source": "REAL_BAILIAN_TRIPO_TASK", "syntheticInput": bool(state.get("synthetic")),
        "groundTruthUsedOnlyLocally": has_truth, "units": "mm",
        "shapeAccuracy": "EVALUATED_AGAINST_SYNTHETIC_TRUTH" if has_truth else "NOT_EVALUATED",
        "coordinates": "RAW_GLB_SCENE_TRANSFORMS_APPLIED_NO_ALIGNMENT_OR_RESCALING",
        "before": topology(source), "segmented": topology(segmented), "after": topology(candidate),
        "segmentationObservedSurface": distances(observed, segmented),
        "segmentationToInputExtentRatio": np.divide(
            segmented.extents, source.extents, out=np.zeros(3), where=source.extents != 0).tolist(),
        "observedSurface": observed_surface, "missingSurface": missing_surface,
        "fullTruthSurface": truth_surface,
        "observedVertexNearestMaxMm": float(vertex_delta.max() * 1000),
        "outputToInputExtentRatio": bounds_ratio,
        "centroidDisplacementMm": float(np.linalg.norm(candidate.bounds.mean(axis=0) - source.bounds.mean(axis=0)) * 1000),
        "acceptance": acceptance, "checks": checks,
        "verdict": ("SYNTHETIC_BASELINE_PASSED" if all(checks.values()) else "NOT_ACCEPTED_FOR_INTEGRATION")
        if has_truth else "REQUIRES_HUMAN_REVIEW",
        "limitations": [
            "最近表面距离不能独立证明局部拓扑或物品真实原貌",
            "云端成功仅表示接口执行成功；原始坐标/尺寸变化不能靠自动缩放隐藏",
            "仅本组合成基线，不是任意扫描物品或真实扫描精度验收",
            "全局自交、壁厚与可制造性未独立验收",
        ],
        "outputSha256": hashlib.sha256((folder / "completed.glb").read_bytes()).hexdigest(),
    }
    write_json(folder / "evaluation.json", report)
    state["evaluation"] = report
    save(folder, state)
    return report

"""Experiment CLI delegating to the single Worker radial implementation."""
import argparse
import hashlib
from pathlib import Path
import sys

import numpy as np

from .config import PROJECT, DemoError, write_json

sys.path.insert(0, str(PROJECT / "services/worker/src"))
from aifix_worker.geometry.mesh_core import topology  # noqa: E402
from aifix_worker.geometry.pipeline import load_mesh  # noqa: E402
from aifix_worker.geometry.radial import (  # noqa: E402
    RadialFitRejected, fit_shell as worker_fit_shell, repair_radial,
)


def fit_shell(*args, **kwargs):
    """Compatibility import for existing standalone experiment checks."""
    try:
        return worker_fit_shell(*args, **kwargs)
    except RadialFitRejected as error:
        message = ("完整环向观测不足，拒绝推断周期规律"
                   if str(error) == "RADIAL_INTACT_OBSERVATION_REQUIRED" else str(error))
        raise DemoError(message) from None


def reconstruct(source, output):
    raw = source.read_bytes()
    original, metadata = load_mesh(raw, "glb", "m", "Y")
    candidate, fit = repair_radial(original, ["B001", "B002"])
    before, after = topology(original), topology(candidate)
    checks = {
        "observedVerticesExactlyPreserved": bool(np.array_equal(
            candidate.vertices[:len(original.vertices)], original.vertices)),
        "observedFacesExactlyPreserved": bool(np.array_equal(
            candidate.faces[:len(original.faces)], original.faces)),
        "allDefectBoundariesClosed": after["boundary_edges"] == 0,
        "noAddedNonManifoldEdges": after["nonmanifold_edges"] <= before["nonmanifold_edges"],
        "consistentWinding": after["consistent_winding"],
        "noDegenerateAddedFaces": after["degenerate_faces"] == 0,
    }
    if not all(checks.values()):
        raise DemoError("补片独立检查失败")
    output.mkdir(parents=True, exist_ok=True)
    file = output / "experimental-local.glb"
    candidate.write_glb(file, patch_face_start=len(original.faces))
    roundtrip, _ = load_mesh(file.read_bytes(), "glb", "m", "Y")
    exported = topology(roundtrip)
    checks.update({
        "exportedBoundaryEdgesZero": exported["boundary_edges"] == 0,
        "exportedNonManifoldEdgesZero": exported["nonmanifold_edges"] == 0,
        "exportedDegenerateFacesZero": exported["degenerate_faces"] == 0,
        "exportedWindingConsistent": exported["consistent_winding"],
    })
    if not all(checks.values()):
        raise DemoError("导出GLB重新导入检查失败")
    candidate.write_obj(output / "experimental-local.obj")
    candidate.subset(np.arange(len(candidate.faces)) >= len(original.faces)).write_glb(
        output / "experimental-local-patch.glb")
    report = {
        "source": "WORKER_IMPLEMENTATION_STANDALONE_EXPERIMENT",
        "method": "radial_shell_patch_v1", "inputSha256": hashlib.sha256(raw).hexdigest(),
        "groundTruthReadForReconstruction": False, "candidateSha256": hashlib.sha256(file.read_bytes()).hexdigest(),
        "units": "mm", "inputMetadata": metadata,
        "inferredRadialOriginXZMm": fit["inferredRadialOriginXZMm"],
        "fits": fit["shellFits"], "patches": fit["patches"],
        "before": before, "after": after, "exportedTopology": exported, "checks": checks,
        "minimumSampledWallGapMm": fit["minimumSampledWallGapMm"],
        "limitations": [
            "仅规则Y轴分层采样、径向单值的成对内外壳缺损，不是通用扫描重建",
            "观测遮挡验证不证明隐藏真实形状；无真值时精度不评价",
            "此CLI不创建正式业务候选；生产执行仍需Java批准与冻结范围",
            "全局自交、制造壁厚和隐藏非周期细节尚未完整验收",
        ],
    }
    write_json(output / "experimental-local-report.json", report)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    result = reconstruct(args.input, args.output)
    print({key: result[key] for key in ("method", "fits", "patches", "checks")}, flush=True)

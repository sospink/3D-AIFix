"""Separate prepare/repair/evaluate processes for a scanned-figurine defect experiment."""
import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path
import sys
import time

import numpy as np
import trimesh

from aifix_worker.geometry.local_symmetry import repair_local_symmetry, weld_copied_cut
from aifix_worker.geometry.mesh_core import Mesh, boundary_loops, topology
from aifix_worker.geometry.pipeline import load_mesh
from aifix_worker.geometry.patch_quality import local_patch_quality
from dev import ROOT


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2))


def prepare(folder):
    """Creates damaged input once. Complete geometry stays exclusively in source/."""
    source = folder/"source/Armadillo.ply.gz"
    raw = gzip.decompress(source.read_bytes())
    complete = trimesh.load(io.BytesIO(raw), file_type="ply", process=False)
    cut_offset = 38.0
    source_vertices, source_faces = np.asarray(complete.vertices), np.asarray(complete.faces)
    selected = source_vertices[source_faces].mean(axis=1)[:, 1] > 0
    vertices, faces, _ = trimesh.intersections.slice_faces_plane(
        source_vertices, source_faces[selected],
        plane_normal=[-1, 0, 0], plane_origin=[cut_offset, 0, 0])
    cut = weld_copied_cut(np.vstack((source_vertices, vertices)),
                         np.vstack((source_faces[~selected], faces+len(source_vertices))))
    used, inverse = np.unique(cut.faces, return_inverse=True)
    cut = Mesh(cut.vertices[used], inverse.reshape(-1, 3))
    target = folder/"input.glb"
    if target.exists():
        raise ValueError("Keep existing experiment input; do not overwrite")
    cut.write_glb(target)
    canonical, _ = load_mesh(target.read_bytes(), "glb", "m", "Y")
    loops = boundary_loops(canonical)
    if len(loops) != 1:
        raise ValueError("Prepared defect must expose a single cut; inspect independently")
    write(folder/"input-provenance.json", {
        "source": "STANFORD_COMPUTER_GRAPHICS_LAB_ARMADILLO",
        "sourceUrl": "https://graphics.stanford.edu/pub/3Dscanrep/armadillo/Armadillo.ply.gz",
        "sourceSha256": hashlib.sha256(source.read_bytes()).hexdigest(),
        "sourceVertices": len(complete.vertices), "sourceFaces": len(complete.faces),
        "inputSha256": hashlib.sha256(target.read_bytes()).hexdigest(),
        "inputTopology": topology(canonical), "cutPlaneXmm": cut_offset,
        "boundaryVertexCount": len(loops[0]),
        "license": "STANFORD_RESEARCH_ONLY_NO_COMMERCIAL_PRODUCT_WITHOUT_PERMISSION",
        "artificialDamageToPublicScan": True, "isOriginalScannerRawPointCloud": False,
        "groundTruthProvidedToReconstruction": False,
    })
    write(folder/"task-spec.json", {
        "kind": "LOCAL_COUNTERPART_SCULPTURE",
        "task": "重建该扫描雕像正X侧被切掉的完整手臂末端部件；利用残缺输入负X侧完好对应部件及局部断口拟合，不允许用平面封口替代体积和细节；仅追加新几何，原顶点/面及其他身体部分必须保持不动。",
        "allowedBoundaryIds": ["B001"],
        "confirmedPriors": {
            "declaration": "EXPERIMENTAL_OPERATOR_HYPOTHESIS_NOT_VERIFIED_TRUE_SYMMETRY",
            "counterpartPlane": {"normal": [1, 0, 0], "offsetMm": 0},
            "missingDirection": [1, 0, 0],
            "scope": "LOCAL_OPPOSITE_PART_ONLY",
        },
    })
    print(json.dumps({"input": str(target), "topology": topology(canonical)}, ensure_ascii=False))


def repair(folder, *, seam_gap=1.5, tension=1.0, output=None):
    """Reconstruction may only open the damaged input, never source/."""
    accesses = []
    source_root = (folder/"source").resolve()
    def audit(event, args):
        if event != "open" or not isinstance(args[0], (str, bytes)):
            return
        path = Path(args[0]).resolve()
        if path.is_relative_to(source_root):
            raise RuntimeError("REFERENCE_READ_FORBIDDEN_DURING_RECONSTRUCTION")
        if path.is_relative_to(folder):
            accesses.append(str(path.relative_to(folder)))
    sys.addaudithook(audit)
    source = folder/"input.glb"
    raw = source.read_bytes()
    mesh, _ = load_mesh(raw, "glb", "m", "Y")
    start = time.monotonic()
    candidate, fit = repair_local_symmetry(
        mesh, "B001", {"normal": [1, 0, 0], "offsetMm": 0, "source": "user_confirmed"},
        seam_gap_mm=seam_gap, collar_tension=tension)
    # Quality budget for this large test is evaluated explicitly. It cannot be
    # silently reported as complete global self-intersection/physical wall checks.
    local = local_patch_quality(mesh, candidate)
    destination = output or folder
    destination.mkdir(parents=True, exist_ok=True)
    candidate_file = destination/"experimental-local.glb"
    candidate.write_glb(candidate_file, len(mesh.faces))
    candidate.write_obj(destination/"experimental-local.obj")
    reloaded, _ = load_mesh(candidate_file.read_bytes(), "glb", "m", "Y")
    initial, final = topology(mesh), topology(reloaded)
    checks = {
        "observedVerticesExactlyPreserved": np.array_equal(candidate.vertices[:len(mesh.vertices)], mesh.vertices),
        "observedFacesExactlyPreserved": np.array_equal(candidate.faces[:len(mesh.faces)], mesh.faces),
        "allDefectBoundariesClosed": final["boundary_edges"] == 0,
        "noNonmanifoldEdges": final["nonmanifold_edges"] == 0,
        "noDegenerateFaces": final["degenerate_faces"] == 0,
        "consistentWinding": final["consistent_winding"],
        "actualMissingVolumeAdded": float(candidate.vertices[:, 0].max()) > float(mesh.vertices[:, 0].max())+5,
        "localNonadjacentIntersectionPassed": local["localIntersection"]["status"] == "PASS",
    }
    report = {
        "kind": "SCULPTURE_COUNTERPART_EXPERIMENT", "method": fit["method"], "fit": fit,
        "inputSha256": hashlib.sha256(raw).hexdigest(),
        "candidateSha256": hashlib.sha256(candidate_file.read_bytes()).hexdigest(),
        "before": initial, "after": final, "checks": {k: bool(v) for k, v in checks.items()},
        "elapsedSeconds": time.monotonic()-start, "localPatchQuality": local,
        "verdict": "LOCAL_CHECKS_PASSED_REVIEW_REQUIRED" if all(checks.values()) else "NOT_ACCEPTED",
        "groundTruthUsed": False, "shapeAccuracy": "NOT_EVALUATED",
        "registeredProductionStrategy": False, "cloudDeployed": False,
        "limitation": "LOCAL_COUNTERPART_HYPOTHESIS; NOT_ARBITRARY_MISSING_HEAD_OR_UNIQUE_POSE",
        "license": "STANFORD_RESEARCH_ONLY_NO_COMMERCIAL_PRODUCT_WITHOUT_PERMISSION",
    }
    write(destination/"experimental-local-report.json", report)
    write(destination/"reconstruction-access-audit.json", {"openedExperimentalFiles": accesses,
                                                      "sourceReferenceRead": False})
    print(json.dumps({"verdict": report["verdict"], "after": final,
                      "elapsedSeconds": report["elapsedSeconds"]}, ensure_ascii=False))


def evaluate(folder):
    """Runs after SHA freeze; no alignment, rescaling or candidate mutation."""
    report = json.loads((folder/"experimental-local-report.json").read_text())
    candidate_path = folder/"experimental-local.glb"
    if hashlib.sha256(candidate_path.read_bytes()).hexdigest() != report["candidateSha256"]:
        raise ValueError("Freeze candidate SHA before reading reference")
    raw = gzip.decompress((folder/"source/Armadillo.ply.gz").read_bytes())
    complete = trimesh.load(io.BytesIO(raw), file_type="ply", process=False)
    scene = trimesh.load(candidate_path, file_type="glb", force="scene", process=False)
    candidate = scene.to_mesh()
    # Trimesh exported GLB units are metres; original source coordinates are mm.
    candidate.vertices *= 1000
    centers = complete.vertices[complete.faces].mean(axis=1)
    missing = trimesh.Trimesh(complete.vertices, complete.faces[
        (centers[:, 0] > 38) & (centers[:, 1] > 0)], process=False)
    points, _ = trimesh.sample.sample_surface(missing, 1024, seed=291)
    # Reuse installed R-tree in the independent Demo interpreter only.
    _, errors, _ = trimesh.proximity.closest_point(candidate, points)
    evaluation = {
        "source": "INDEPENDENT_POSTHOC_PUBLIC_SCAN_ARTIFICIAL_DAMAGE",
        "candidateSha256": report["candidateSha256"], "sampleCount": len(points),
        "missingSurface": {"p95Mm": float(np.quantile(errors, .95)), "maxMm": float(errors.max()),
                           "meanMm": float(errors.mean())},
        "groundTruthUsedDuringReconstruction": False,
        "coordinates": "RAW_MM_NO_ALIGNMENT_NO_RESCALING",
        "counterpartAsymmetryIsNotRemovedUsingTruth": True,
        "verdict": "REQUIRES_VISUAL_AND_SHAPE_REVIEW",
        "license": report["license"],
    }
    write(folder/"experimental-local-evaluation.json", evaluation)
    print(json.dumps(evaluation, ensure_ascii=False))


def publish(folder):
    """Expose only actual research artifacts through the existing local viewer."""
    import shutil
    destination = ROOT/"demo/tripo-repair/.run/statue-research-20261207"
    destination.mkdir(parents=True, exist_ok=True)
    report = json.loads((folder/"experimental-local-report.json").read_text())
    if (folder/"experimental-local-evaluation.json").is_file():
        report["independentEvaluation"] = json.loads((folder/"experimental-local-evaluation.json").read_text())
    first = json.loads((folder/"gpt-assisted/state.private.json").read_text())
    next_path = folder/"gpt-assisted-refined/state.private.json"
    refined = json.loads(next_path.read_text()) if next_path.is_file() else {}
    report["gptSummary"] = (
        f"GPT＋算法首轮：{first.get('status', '进行中')}。"
        f"读取真实拒绝报告后第二轮：{refined.get('status', '进行中')}。"
        "原输入回填不会算修复成功；生成程序仅在无网络/无密钥CPU容器中执行。"
    )
    quality_path = folder/"gpt-independent-quality.json"
    quality = json.loads(quality_path.read_text()) if quality_path.is_file() else {}
    report["gptCandidateAvailable"] = (refined.get("status") == "CANDIDATE"
                                      and quality.get("verdict") == "LOCAL_CHECKS_PASSED_REVIEW_REQUIRED")
    if report["gptCandidateAvailable"]:
        shutil.copyfile(folder/"gpt-assisted-refined/output/gpt-candidate.glb",
                        destination/"experimental-gpt.glb")
    for name in ("input.glb", "experimental-local.glb"):
        shutil.copyfile(folder/name, destination/name)
    write(destination/"sculpture-report.json", report)
    write(destination/"state.private.json", {"kind": "LOCAL_RESEARCH_ONLY", "stages": {}})
    for name in ("input.glb", "experimental-local.glb"):
        assert hashlib.sha256((folder/name).read_bytes()).digest() == hashlib.sha256((destination/name).read_bytes()).digest()
    print("http://localhost:5206/sculpture?run=statue-research-20261207")


def inspect_gpt(folder):
    arm = folder/"gpt-assisted-refined"
    state = json.loads((arm/"state.private.json").read_text())
    if not state.get("responseReceived"):
        raise ValueError("GPT request has no confirmed response; do not resend")
    with np.load(arm/"output/candidate.npz", allow_pickle=False) as data:
        candidate = Mesh(data["vertices"].copy(), data["faces"].copy())
    original, _ = load_mesh((folder/"input.glb").read_bytes(), "glb", "m", "Y")
    result = {"candidateSha256": state.get("candidateSha256"),
              "generatedCodeSha256": state.get("generatedCodeSha256"),
              "groundTruthRead": False, "initialHostStatus": state.get("status")}
    if len(candidate.faces) > len(original.faces):
        result["localPatchQuality"] = local_patch_quality(original, candidate)
        result["localChecksPassed"] = result["localPatchQuality"]["localIntersection"]["status"] == "PASS"
    else:
        result["localChecksPassed"] = False
    result["verdict"] = "LOCAL_CHECKS_PASSED_REVIEW_REQUIRED" if (
        state.get("status") == "CANDIDATE" and result["localChecksPassed"]) else "NOT_ACCEPTED"
    write(folder/"gpt-independent-quality.json", result)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=("prepare", "repair", "evaluate", "publish", "inspect-gpt"))
    parser.add_argument("--folder", type=Path, default=ROOT/".run/statue-complex-20261207")
    parser.add_argument("--seam-gap", type=float, default=1.5)
    parser.add_argument("--tension", type=float, default=1)
    parser.add_argument("--attempt", help="Named immutable research attempt")
    args = parser.parse_args()
    folder = args.folder.resolve()
    if not folder.is_relative_to((ROOT/".run").resolve()):
        raise SystemExit("Only an isolated project .run experiment folder is allowed")
    if args.phase == "repair":
        import re
        if args.attempt and not re.fullmatch(r"[a-z0-9-]{1,60}", args.attempt):
            raise SystemExit("Invalid attempt name")
        output = folder/"attempts"/args.attempt if args.attempt else folder
        if args.attempt and output.exists():
            raise SystemExit("Keep prior attempts immutable")
        repair(folder, seam_gap=args.seam_gap, tension=args.tension, output=output)
    else:
        {"prepare": prepare, "evaluate": evaluate, "publish": publish,
         "inspect-gpt": inspect_gpt}[args.phase](folder)

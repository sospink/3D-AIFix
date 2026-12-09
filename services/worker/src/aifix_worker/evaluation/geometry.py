"""Read-only diagnostics on a frozen, millimetre-space export."""

import hashlib
from importlib.resources import files

import numpy as np

from ..geometry.mesh_core import point_mesh_distances, sample_surface
from ..geometry.patch_quality import _triangles_intersect
from ..geometry.quality import distribution

FACE_LIMIT = 180_000
PAIR_LIMIT = 160_000
BROAD_LIMIT = 3_000_000
RAY_TEST_LIMIT = 4_000_000
DONOR_INPUTS = {
    "5af171d47e9248704584417ceaf3bcee5172a3c86abc332918e092e65bf0315a",  # scanned fixture GLB
    "ab67c0062cc7256fd5b6eb361131be901f6150cd6cab814c128c94107b79e873",  # canonical mm OBJ
}
TRUTH_SHA = "a9bf9643d830ec0a24199b26d9c9c39b57c61df6a1a06f0c1672f32aaa416d5c"


def intersections(mesh, pair_limit=PAIR_LIMIT):
    n = len(mesh.faces)
    out = dict(
        status="INCOMPLETE",
        scope="ALL_CANDIDATE_FACE_PAIRS_WITHOUT_SHARED_VERTEX",
        faceCount=n,
        testedPairCount=0,
        intersectionCount=0,
        allEligiblePairsChecked=False,
        pairBudget=pair_limit,
        broadphaseBudget=BROAD_LIMIT,
        exampleFacePairs=[],
    )
    if n > FACE_LIMIT:
        return out | {"reasonCode": "FACE_BUDGET"}
    try:
        from scipy.spatial import cKDTree
    except ImportError:
        return out | {"status": "NOT_EVALUATED", "reasonCode": "SCIPY_UNAVAILABLE"}
    tri = mesh.vertices[mesh.faces]
    mid = tri.mean(axis=1)
    radius = np.linalg.norm(tri - mid[:, None], axis=2).max(axis=1)
    eps = max(1e-9, float(np.ptp(mesh.vertices, axis=0).max()) * 1e-10)
    out["intersectionToleranceMm"] = eps
    lo, hi = tri.min(axis=1) - eps, tri.max(axis=1) + eps
    tree = cKDTree(mid)
    broad = 0
    for start in range(0, n, 128):
        points = mid[start : start + 128]
        radii = radius[start : start + 128] + radius.max() + 2 * eps
        length = tree.query_ball_point(points, radii, return_length=True)
        broad += int(length.sum())
        if broad > BROAD_LIMIT:
            return out | {"reasonCode": "BROADPHASE_BUDGET"}
        neighbours = tree.query_ball_point(points, radii)
        a = np.repeat(np.arange(start, start + len(points)), length)
        b = np.concatenate(neighbours).astype(int)
        keep = (b > a) & (lo[a] <= hi[b]).all(axis=1) & (lo[b] <= hi[a]).all(axis=1)
        a, b = a[keep], b[keep]
        for j in range(0, len(a), 2048):
            aa, bb = a[j : j + 2048], b[j : j + 2048]
            keep = ~(mesh.faces[aa, :, None] == mesh.faces[bb, None, :]).any(axis=(1, 2))
            aa, bb = aa[keep], bb[keep]
            if out["testedPairCount"] + len(aa) > pair_limit:
                return out | {"reasonCode": "PAIR_BUDGET"}
            hit = _triangles_intersect(tri[aa], tri[bb], eps)
            out["testedPairCount"] += len(aa)
            out["intersectionCount"] += int(hit.sum())
            if hit.any():
                out["status"] = "FAIL"
                examples = np.column_stack([aa[hit], bb[hit]])[
                    : max(0, 8 - len(out["exampleFacePairs"]))
                ]
                out["exampleFacePairs"].extend(examples.tolist())
    return out | {
        "status": "FAIL" if out["intersectionCount"] else "PASS",
        "allEligiblePairsChecked": True,
    }


def wall_thickness(mesh, topology, minimum_required_mm=None):
    n = len(mesh.faces)
    out = dict(
        status="NOT_EVALUATED",
        scope="AREA_STRATIFIED_FACE_CENTRES_FIRST_NORMAL_EXIT",
        sampleCount=0,
        validCount=0,
        distanceMm=distribution([]),
        units="mm",
        minimumRequiredMm=minimum_required_mm,
        minimumFacingCosine=0.5,
        isGuaranteedMinimum=False,
        seed=6109,
        assessment="NO_SPECIFIED_THRESHOLD",
    )
    if (
        not topology.get("watertight")
        or not topology.get("consistentWinding")
        or topology.get("nonManifoldEdgeCount")
        or topology.get("degenerateFaceCount")
    ):
        return out | {"reasonCode": "REQUIRES_CLOSED_CONSISTENT_MESH"}
    if n > FACE_LIMIT or n < 4:
        return out | {"reasonCode": "FACE_BUDGET_OR_EMPTY"}
    tri = mesh.vertices[mesh.faces]
    e1, e2 = tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]
    normals = np.cross(e1, e2)
    areas = np.linalg.norm(normals, axis=1)
    if np.any(areas <= 0):
        return out | {"reasonCode": "DEGENERATE_FACE"}
    normals /= areas[:, None]
    requested = min(96, n, RAY_TEST_LIMIT // n)
    rng = np.random.default_rng(out["seed"])
    ids = np.unique(
        np.searchsorted(
            np.cumsum(areas),
            ((np.arange(requested) + rng.random(requested)) / requested) * areas.sum(),
        )
    )
    eps = max(1e-9, float(np.ptp(mesh.vertices, axis=0).max()) * 1e-9)
    valid = []
    for face_id in ids:
        origin = tri[face_id].mean(axis=0)
        direction = -normals[face_id]
        cross = np.cross(direction, e2)
        det = np.einsum("ij,ij->i", e1, cross)
        indices = np.flatnonzero(abs(det) > areas * 1e-10)
        offset = origin - tri[indices, 0]
        u = np.einsum("ij,ij->i", offset, cross[indices]) / det[indices]
        q = np.cross(offset, e1[indices])
        v = (q @ direction) / det[indices]
        t = np.einsum("ij,ij->i", e2[indices], q) / det[indices]
        hits = np.flatnonzero(
            (indices != face_id) & (u >= -1e-10) & (v >= -1e-10) & (u + v <= 1 + 1e-10) & (t > eps)
        )
        if not len(hits):
            continue
        first = hits[np.argmin(t[hits])]
        if normals[indices[first]] @ direction >= out["minimumFacingCosine"]:
            valid.append(float(t[first]))
    out.update(
        sampleCount=len(ids),
        validCount=len(valid),
        distanceMm=distribution(valid),
        rayToleranceMm=eps,
        sampledFaceFraction=len(ids) / n,
        validFraction=len(valid) / len(ids),
        requestedSampleCount=requested,
    )
    if valid:
        out["status"] = "EVALUATED" if len(valid) == len(ids) else "INCOMPLETE"
    if len(valid) != len(ids):
        out["reasonCode"] = "NO_OPPOSING_EXIT_FOR_SOME_NORMALS"
    if minimum_required_mm is not None and valid:
        out["belowThresholdCount"] = sum(x < minimum_required_mm for x in valid)
        out["assessment"] = (
            "SAMPLES_BELOW_THRESHOLD"
            if out["belowThresholdCount"]
            else "NO_SAMPLED_VALUE_BELOW_THRESHOLD"
        )
    return out


def shape_accuracy(patch, input_sha):
    if input_sha not in DONOR_INPUTS or patch is None:
        return {"status": "NOT_EVALUATED", "reasonCode": "NO_REGISTERED_WITHHELD_REGION"}
    if len(patch.faces) > 25_000:
        return {"status": "NOT_EVALUATED", "reasonCode": "DISTANCE_BUDGET"}
    from ..geometry.pipeline import load_mesh

    raw = files(__package__).joinpath("donor-withheld.glb").read_bytes()
    if hashlib.sha256(raw).hexdigest() != TRUTH_SHA:
        return {"status": "NOT_EVALUATED", "reasonCode": "WITHHELD_DIGEST_MISMATCH"}
    truth, _ = load_mesh(raw, "glb", "m", "Y")
    seed = 4108
    count = 1024
    rng = np.random.default_rng(seed)
    forward = distribution(point_mesh_distances(sample_surface(patch, count, rng), truth))
    reverse = distribution(point_mesh_distances(sample_surface(truth, count, rng), patch))
    return dict(
        status="EVALUATED",
        scope="PAIRED_SYNTHETIC_WITHHELD_REGION",
        units="mm",
        seed=seed,
        samplesPerDirection=count,
        patchToTruthMm=forward,
        truthToPatchMm=reverse,
        referenceSha256=TRUTH_SHA,
        inputSha256=input_sha,
        worstP95Mm=max(forward["p95"], reverse["p95"]),
    )


def evaluate(candidate, topology, patch, input_sha):
    return {
        "methodVersion": "frozen-surface-v1",
        "selfIntersection": intersections(candidate),
        "wallThickness": wall_thickness(candidate, topology),
        "shapeAccuracy": shape_accuracy(patch, input_sha),
    }


def quality_checks(report):
    cross, wall, shape = (report[k] for k in ("selfIntersection", "wallThickness", "shapeAccuracy"))
    cross_message = (
        f"在全模型非共顶点面中检测到 {cross['intersectionCount']} 对相交。"
        if cross["intersectionCount"]
        else f"检验 {cross['testedPairCount']} 对候选非邻接面，未发现交叉。"
        if cross["status"] == "PASS"
        else "全模型非邻接面检查未完成。"
    )
    thickness = wall["distanceMm"]["min"]
    wall_message = (
        f"法线对壁采样命中 {wall['validCount']}/{wall['sampleCount']}，采样最小厚度 {thickness:.3f} mm。"
        if thickness is not None
        else "未取得可信对壁厚度。"
    )
    if wall["minimumRequiredMm"] is None:
        wall_message += "未指定最低壁厚要求。"
    shape_message = (
        f"与独立保留的缺失区域双向比对，每向 {shape['samplesPerDirection']} 个采样点，较差方向 P95 {shape['worstP95Mm']:.4f} mm。"
        if shape["status"] == "EVALUATED"
        else "当前输入没有匹配的独立缺失区域参照或超出验证预算。"
    )
    return [
        {"id": "global_self_intersection", "status": cross["status"], "message": cross_message},
        {"id": "sampled_wall_thickness", "status": wall["status"], "message": wall_message},
        {"id": "shape_accuracy", "status": shape["status"], "message": shape_message},
    ]


def frozen_quality(candidate_path, patch_path, topology, input_sha):
    from ..geometry.pipeline import load_candidate_mesh

    if topology["faceCount"] > FACE_LIMIT:
        return {
            "methodVersion": "frozen-surface-v1",
            "shapeAccuracy": {"status": "NOT_EVALUATED", "reasonCode": "FACE_BUDGET"},
            "selfIntersection": dict(
                status="INCOMPLETE",
                reasonCode="FACE_BUDGET",
                testedPairCount=0,
                intersectionCount=0,
                allEligiblePairsChecked=False,
            ),
            "wallThickness": dict(
                status="NOT_EVALUATED",
                reasonCode="FACE_BUDGET",
                sampleCount=0,
                validCount=0,
                distanceMm=distribution([]),
                minimumRequiredMm=None,
            ),
        }

    def read(path):
        fmt = path.suffix.lower()[1:]
        return load_candidate_mesh(path.read_bytes(), fmt, "m" if fmt == "glb" else "mm", "Y")[0]

    return evaluate(
        read(candidate_path),
        topology,
        read(patch_path) if patch_path and input_sha in DONOR_INPUTS else None,
        input_sha,
    )

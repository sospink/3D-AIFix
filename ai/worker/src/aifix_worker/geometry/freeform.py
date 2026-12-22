"""Observed-collar thin-plate interpolation in a single injective local chart.

No shape database, hidden truth, pretrained inference or generated code is used.
Large missing semantic parts and folded/multivalued charts are deliberately refused.
"""
import numpy as np
from scipy.interpolate import RBFInterpolator
from scipy.spatial import cKDTree
import triangle

from .mesh_core import Mesh, boundary_loops
from .repair import SurfaceFitRejected

DEFAULTS = {"smoothing": .001, "maxDeviationMm": .2, "targetEdgeMm": 2.0}


def _validate_chart(points):
    """Simple PSLG validation only; analysis does not construct any triangles."""
    end = np.roll(points, -1, axis=0)
    if abs(np.sum(points[:, 0]*end[:, 1] - points[:, 1]*end[:, 0])) < 1e-10:
        raise ValueError("FREEFORM_CHART_DEGENERATE")
    def cross(a, b):
        return a[..., 0]*b[..., 1] - a[..., 1]*b[..., 0]
    for i in range(len(points)):
        j = np.arange(i+2, len(points))
        if i == 0:
            j = j[j != len(points)-1]
        a, b, c, d = points[i], end[i], points[j], end[j]
        overlap = np.all(np.maximum(np.minimum(a, b), np.minimum(c, d))
                         <= np.minimum(np.maximum(a, b), np.maximum(c, d)) + 1e-10, axis=1)
        intersect = ((cross(b-a, c-a)*cross(b-a, d-a) <= 1e-12)
                     & (cross(d-c, a-c)*cross(d-c, b-c) <= 1e-12) & overlap)
        if np.any(intersect):
            raise ValueError("FREEFORM_CHART_SELF_INTERSECTING")


def parameters(value):
    if value is None:
        return DEFAULTS.copy()
    if not isinstance(value, dict) or set(value) - set(DEFAULTS):
        raise ValueError("INVALID_FREEFORM_PARAMETERS")
    result = DEFAULTS | value
    for key, low, high in (("smoothing", 0, .1), ("maxDeviationMm", .01, 2),
                           ("targetEdgeMm", .2, 10)):
        item = result[key]
        if type(item) not in (int, float) or not np.isfinite(item) or not low <= item <= high:
            raise ValueError("INVALID_FREEFORM_PARAMETERS")
    return result


def fit_freeform(mesh, loop, options=None):
    opts = parameters(options)
    fit = {"scope": "LOCAL_SINGLE_VALUED_HEIGHTFIELD_FROM_OBSERVED_COLLAR",
           "parameters": opts, "usesGroundTruth": False}

    def reject(code):
        raise SurfaceFitRejected(code, fit)

    if len(mesh.faces) > 200_000 or len(loop) > 512 or len(loop) < 6:
        reject("FREEFORM_COMPLEXITY_OR_BOUNDARY_LIMIT")
    boundary = mesh.vertices[loop]
    origin = boundary.mean(axis=0)
    _, singular, basis = np.linalg.svd(boundary - origin, full_matrices=False)
    if singular[1] < 1e-6:
        reject("FREEFORM_CHART_DEGENERATE")
    flat = (boundary - origin) @ basis[:2].T
    _validate_chart(flat)
    diameter = float(np.linalg.norm(np.ptp(flat, axis=0)))
    fit["boundaryDiameterMm"] = diameter
    if diameter < .1 or diameter > 100:
        reject("FREEFORM_LOCAL_DIAMETER_LIMIT")
    support_mask = np.zeros(len(mesh.vertices), dtype=bool)
    support_mask[loop] = True
    for _ in range(4):
        face_ids = np.flatnonzero(np.any(support_mask[mesh.faces], axis=1))
        support_mask[np.unique(mesh.faces[face_ids])] = True
    support = np.flatnonzero(support_mask)
    fit["observedSupportVertexCount"] = len(support)
    if len(support) < len(loop) + 12 or len(support) > 12_000:
        reject("FREEFORM_COLLAR_SUPPORT_LIMIT")
    triangles = mesh.vertices[mesh.faces[face_ids]]
    centroids = (triangles.mean(axis=1) - origin) @ basis[:2].T
    inside = np.zeros(len(centroids), dtype=bool)
    for a, b in zip(flat, np.roll(flat, -1, axis=0)):
        crossing = (a[1] > centroids[:, 1]) != (b[1] > centroids[:, 1])
        if abs(b[1] - a[1]) > 1e-15:
            inside ^= crossing & (centroids[:, 0] <
                                  (b[0] - a[0]) * (centroids[:, 1] - a[1]) / (b[1] - a[1]) + a[0])
    if np.any(inside):
        reject("FREEFORM_CHART_OVERLAPS_OBSERVED_SURFACE")
    normals = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-30)
    dots = normals @ basis[2]
    if np.mean(dots) < 0:
        basis[2] *= -1
        dots *= -1
    fit["planeNormal"] = basis[2].tolist()
    fit["planeOriginMm"] = origin.tolist()
    fit["minimumChartNormalDot"] = float(dots.min())
    if dots.min() < .35:
        reject("FREEFORM_FOLDED_OR_VERTICAL_CHART")
    local = (mesh.vertices[support] - origin) @ basis.T
    # Prevent two sheets at the same chart location, including an adjacent inner shell.
    near = cKDTree(local[:, :2]).query_pairs(diameter * 1e-6, output_type="ndarray")
    if len(near) and np.max(np.abs(local[near[:, 0], 2] - local[near[:, 1], 2])) > .001:
        reject("FREEFORM_MULTIVALUED_CHART")
    # Deterministic spatial coverage, bounded dense solve. Boundary vertices remain exact
    # in the output even when support is reduced for fitting.
    if len(local) > 512:
        order = np.lexsort((local[:, 1], local[:, 0]))
        local = local[order[np.linspace(0, len(order) - 1, 512, dtype=int)]]
    xy = local[:, :2] / diameter
    height = local[:, 2]
    fit["fitSupportVertexCount"] = len(local)
    holdout_errors = []
    # Four spatially interleaved masks test unseen observed samples, not hidden shape.
    bins = np.floor((xy - xy.min(axis=0)) * 19).astype(int)
    group = (bins[:, 0] + 3 * bins[:, 1]) % 4
    try:
        for index in range(4):
            test = group == index
            if np.count_nonzero(test) < 3 or np.count_nonzero(~test) < 12:
                reject("FREEFORM_HOLDOUT_SUPPORT_INSUFFICIENT")
            model = RBFInterpolator(xy[~test], height[~test], kernel="thin_plate_spline",
                                    smoothing=opts["smoothing"], degree=1)
            holdout_errors.extend(np.abs(model(xy[test]) - height[test]).tolist())
        errors = np.asarray(holdout_errors)
        fit["observedHoldout"] = {
            "folds": 4, "sampleCount": len(errors), "p95Mm": float(np.quantile(errors, .95)),
            "maxMm": float(errors.max()), "scope": "OBSERVED_COLLAR_ONLY_NOT_MISSING_SURFACE",
        }
        if np.quantile(errors, .95) > opts["maxDeviationMm"] or errors.max() > 3 * opts["maxDeviationMm"]:
            reject("FREEFORM_OBSERVED_HOLDOUT_FAILED")
        model = RBFInterpolator(xy, height, kernel="thin_plate_spline",
                                smoothing=opts["smoothing"], degree=1)
    except np.linalg.LinAlgError:
        reject("FREEFORM_FIT_UNDERDETERMINED")

    def lift(points):
        h = model(points / diameter)
        # This is a user-visible hypothesis bound, not a guarantee of true shape.
        if (not np.all(np.isfinite(h)) or
                h.min() < height.min() - diameter * .25 or
                h.max() > height.max() + diameter * .25):
            reject("FREEFORM_EXTRAPOLATION_ENVELOPE_EXCEEDED")
        return origin + points @ basis[:2] + h[:, None] * basis[2]

    return flat, lift, fit


def freeform_eligibility(mesh, loop):
    try:
        _, _, fit = fit_freeform(mesh, loop)
        return {"eligible": True, "reasonCode": "OBSERVED_COLLAR_HEIGHTFIELD_VALIDATED",
                "fit": fit, "requiresHumanConfirmation": True}
    except SurfaceFitRejected as error:
        return {"eligible": False, "reasonCode": str(error), "fit": error.fit,
                "requiresHumanConfirmation": True}
    except (ValueError, np.linalg.LinAlgError):
        return {"eligible": False, "reasonCode": "FREEFORM_CHART_OR_NUMERICAL_FAILURE",
                "requiresHumanConfirmation": True}


def repair_freeform(mesh, boundary_id, options=None):
    identifiers = {f"B{i + 1:03d}": loop for i, loop in enumerate(boundary_loops(mesh))}
    if boundary_id not in identifiers:
        raise ValueError("FREEFORM_EXPLICIT_BOUNDARY_REQUIRED")
    loop = identifiers[boundary_id]
    flat, lift, fit = fit_freeform(mesh, loop, options)
    opts = fit["parameters"]
    area = abs(float(np.sum(flat[:, 0] * np.roll(flat[:, 1], -1)
                            - flat[:, 1] * np.roll(flat[:, 0], -1)))) / 2
    target_area = opts["targetEdgeMm"] ** 2 / 2
    if area / target_area > 20_000:
        raise ValueError("FREEFORM_TRIANGULATION_BUDGET_EXCEEDED")
    n = len(loop)
    triangulated = triangle.triangulate({
        "vertices": flat, "segments": np.column_stack((np.arange(n), np.roll(np.arange(n), -1))),
    }, f"pYqa{target_area:.8f}Q")
    uv = triangulated.get("vertices")
    faces = triangulated.get("triangles")
    if (uv is None or faces is None or len(uv) > 30_000 or len(faces) > 60_000
            or len(uv) < n or not np.array_equal(uv[:n], flat)):
        raise ValueError("FREEFORM_TRIANGULATION_INVALID")
    # Triangle returns CCW; the patch must reverse the original open-edge direction.
    signed = np.sum(flat[:, 0] * np.roll(flat[:, 1], -1) - flat[:, 1] * np.roll(flat[:, 0], -1))
    if signed > 0:
        faces = faces[:, ::-1]
    added = lift(uv[n:])
    indices = np.r_[loop, np.arange(len(mesh.vertices), len(mesh.vertices) + len(added))]
    fit["originalBoundaryVerticesPreserved"] = True
    fit["hiddenSurfaceAccuracy"] = "NOT_EVALUATED"
    return Mesh(np.vstack((mesh.vertices, added)), np.vstack((mesh.faces, indices[faces]))), fit

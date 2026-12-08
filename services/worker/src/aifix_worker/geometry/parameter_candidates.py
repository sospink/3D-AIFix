"""Version-bound choices derived from observed geometry. No missing surface is used."""

import numpy as np


def _same_measured_parameters(observed, approved, lengths):
    if observed is None or approved is None:
        return observed is None and approved is None
    if not isinstance(approved, dict) or approved.keys() != observed.keys():
        return False
    if approved["source"] != observed["source"]:
        return False
    for field, expected_size in lengths.items():
        value = approved[field]
        numbers = [value] if expected_size == 1 else value
        if (
            not isinstance(numbers, list)
            or len(numbers) != expected_size
            or any(type(n) not in (float, int) or not np.isfinite(n) for n in numbers)
        ):
            return False
        # Canonical OBJ stores 12 decimal places in millimetres. Unit normals
        # use chord distance (approximately radians for these tiny angles).
        tolerance = 1e-10 if field == "normal" else 1e-9
        if np.linalg.norm(np.asarray(numbers) - np.asarray(observed[field])) > tolerance:
            return False
    return True


def verify_measured_prior(analysis, payload):
    params = payload.get("parameters") or {}
    if not any(
        isinstance(params.get(k), dict) and params[k].get("source") == "measured_candidate"
        for k in ("symmetryPlane", "donorRegion")
    ):
        return
    for loop in analysis["boundaryLoops"]:
        if loop["id"] != params.get("boundaryLoopId"):
            continue
        for option in (
            loop["methodEligibility"]
            .get(payload.get("strategy"), {})
            .get("parameterCandidates", [])
        ):
            measured = option["parameters"]
            if _same_measured_parameters(
                measured.get("symmetryPlane"),
                params.get("symmetryPlane"),
                {"normal": 3, "offsetMm": 1},
            ) and _same_measured_parameters(
                measured.get("donorRegion"),
                params.get("donorRegion"),
                {"centerMm": 3, "radiusMm": 1},
            ):
                return
    raise ValueError("MEASURED_SYMMETRY_EVIDENCE_MISMATCH")


def option(parameters, reason, bounds=None):
    return {"parameters": parameters, "reason": reason, "parameterBounds": bounds or {}}


def bounded(lo, hi):
    return {"min": float(lo), "max": float(hi)}


def freeform_option(loop, fit):
    held = fit["observedHoldout"]
    edge = loop["sampling"]["edgeLengthMm"]["median"]
    diameter = fit["boundaryDiameterMm"]
    error = max(held["p95Mm"], held["maxMm"] / 3)
    tolerance = min(0.2, max(0.01, error * 1.5, 0.01 * edge))
    target = float(np.clip(min(edge, diameter / 4), 0.2, 10))
    bounds = {
        "freeform.smoothing": bounded(0.0001, 0.003),
        "freeform.maxDeviationMm": bounded(
            max(0.01, error), max(tolerance, min(0.2, error * 2 + 0.01))
        ),
        "freeform.targetEdgeMm": bounded(max(0.2, 0.65 * target), min(10, 1.5 * target)),
    }
    return option(
        {
            "boundaryLoopId": loop["id"],
            "freeform": {"smoothing": 0.001, "targetEdgeMm": target, "maxDeviationMm": tolerance},
        },
        f"边界边长中位数 {edge:.3g} mm，四折邻域留出 P95 {held['p95Mm']:.3g} mm。",
        bounds,
    )


def measured_counterpart(mesh, loop):
    """Fit a reflection plane from paired opposite-side samples sharing transverse coordinates."""
    if (
        not 6 <= loop["edgeCount"] <= 768
        or len(mesh.faces) > 100_000
        or loop["planarityResidualMm"] > 0.1
    ):
        return None
    from scipy.spatial import cKDTree
    from scipy.sparse import csr_matrix
    from scipy.sparse.csgraph import connected_components

    verts = mesh.vertices
    # Ignore spatially unrelated shells in the correspondence evidence.
    a, b, c = mesh.faces.T
    graph = csr_matrix(
        (np.ones(3 * len(a), dtype=bool), (np.r_[a, b, c], np.r_[b, c, a])),
        shape=(len(verts), len(verts)),
    )
    _, labels = connected_components(graph, directed=False)
    ring = np.asarray(loop["vertexIndices"])
    same = labels == labels[ring[0]]
    pts = verts[same]
    if len(pts) < 64:
        return None
    edge = float(loop["sampling"]["edgeLengthMm"]["median"])
    center = verts[ring].mean(axis=0)
    _, _, basis = np.linalg.svd(verts[ring] - center, full_matrices=False)
    normal = basis[2]
    uv = pts @ basis[:2].T
    axial = pts @ normal
    cut = float(center @ normal)
    if np.median(axial) > cut:
        normal = -normal
        axial = -axial
        cut = -cut
    # Pair exact projected coordinates at mesh precision. If little evidence is
    # available, omit the hypothesis. The missing cap does not enter the fit.
    bin_size = max(1e-6, edge * 1e-4)
    _, key = np.unique(np.round(uv / bin_size).astype("i8"), axis=0, return_inverse=True)
    lo = np.full(key.max() + 1, np.inf)
    hi = np.full_like(lo, -np.inf)
    np.minimum.at(lo, key, axial)
    np.maximum.at(hi, key, axial)
    mid = (lo + hi) * 0.5
    supports = (hi - lo > edge * 2) & (hi < cut - edge * 0.25)
    if supports.sum() < 12:
        return None
    offset = float(np.median(mid[supports]))
    scatter = float(np.quantile(abs(mid[supports] - offset), 0.95))
    if scatter > edge * 0.1 or cut - offset < max(0.5, edge):
        return None
    if abs(offset) < 1e-8:
        offset = 0.0
    normal[np.abs(normal) < 1e-9] = 0
    normal /= np.linalg.norm(normal)
    tested = pts[(axial > offset + edge) & (axial < cut - edge * 0.25)]
    if len(tested) < 16:
        return None
    tested = tested[:: max(1, len(tested) // 2048)]
    mirrored = tested - 2 * (tested @ normal - offset)[:, None] * normal
    d = cKDTree(pts).query(mirrored)[0]
    residual = float(np.quantile(d, 0.95))
    if residual > edge * 0.2:
        return None
    donor = pts[np.argmin(axial)]
    if donor @ normal >= 2 * offset - cut - edge:
        return None
    return (
        {"normal": normal.tolist(), "offsetMm": offset, "source": "measured_candidate"},
        {
            "centerMm": donor.tolist(),
            "radiusMm": float(np.clip(edge * 0.5, 0.01, 1000)),
            "source": "measured_candidate",
        },
        {
            "pairedCrossSections": int(supports.sum()),
            "matchedSampleCount": len(tested),
            "observedP95Mm": residual,
            "midplaneOffsetP95Mm": scatter,
        },
    )


def exact_mirror_choices(mesh, loop):
    """Use the same 7-decimal position convention as the registered mirror solver."""
    if len(mesh.faces) > 15000:
        return []
    points = mesh.vertices
    tri = points[mesh.faces]

    def face_key(face):
        return tuple(sorted(map(tuple, face)))

    observed = {face_key(face) for face in np.round(tri, 7)}
    center = (points.min(axis=0) + points.max(axis=0)) * 0.5
    choices = []
    for axis in range(3):
        transverse = np.delete(points, axis, axis=1)
        _, groups = np.unique(np.round(transverse, 7), axis=0, return_inverse=True)
        minima = np.full(groups.max() + 1, np.inf)
        maxima = np.full_like(minima, -np.inf)
        np.minimum.at(minima, groups, points[:, axis])
        np.maximum.at(maxima, groups, points[:, axis])
        paired = maxima - minima > 1e-6
        if paired.sum() >= 8:
            center[axis] = np.median((minima[paired] + maxima[paired]) / 2)
        reflected = tri.copy()
        reflected[:, :, axis] = 2 * center[axis] - reflected[:, :, axis]
        misses = np.fromiter(
            (face_key(f) not in observed for f in np.round(reflected, 7)), dtype=bool
        )
        if not misses.any() or np.count_nonzero(~misses) < max(12, len(tri) // 2):
            continue
        side = reflected[misses, :, axis].mean(axis=1) - center[axis]
        direction = 1 if np.all(side > 1e-8) else -1 if np.all(side < -1e-8) else 0
        if not direction:
            continue
        # Verify deficits attach to every selected boundary edge, never a remote shell.
        patch = np.round(reflected[misses], 7)
        counts = {}
        for f in patch:
            for a, b in zip(f, np.roll(f, -1, axis=0)):
                edge = tuple(sorted((tuple(a), tuple(b))))
                counts[edge] = counts.get(edge, 0) + 1
        ring = np.round(points[loop["vertexIndices"]], 7)
        expected = {
            tuple(sorted((tuple(a), tuple(b)))) for a, b in zip(ring, np.roll(ring, -1, axis=0))
        }
        if {edge for edge, n in counts.items() if n == 1} != expected:
            continue
        plane = {
            "normal": (np.eye(3)[axis] * direction).tolist(),
            "offsetMm": float(center[axis] * direction),
            "source": "measured_candidate",
        }
        choices.append(
            option(
                {"boundaryLoopId": loop["id"], "symmetryPlane": plane},
                f"观测面中 {len(tri) - int(misses.sum())} 面有反射对应，剩余 {int(misses.sum())} 面恰好与目标边界接合。",
            )
        )
    return choices


def attach(mesh, loops, repairable, cleanup):
    if cleanup["eligible"]:
        cleanup["parameterCandidates"] = [
            option({"removeDegenerateFaces": True}, "仅清理实测的重复角点三角面。")
        ]
    for loop in loops:
        methods = loop["methodEligibility"]
        loop_id = loop["id"]
        for method, ev in methods.items():
            if not ev["eligible"]:
                continue
            if method == "freeform_patch_v1":
                chosen = freeform_option(loop, ev["fit"])
            elif method == "multi_boundary_patch_v1":
                chosen = option(
                    {"boundaryLoopIds": ev["boundaryLoopIds"], "removeDegenerateFaces": True},
                    "按实际保存的每个孔口用途取修复子集。",
                )
            elif method == "radial_shell_patch_v1":
                chosen = option(
                    {"boundaryLoopIds": ev["boundaryLoopIds"]}, "内外壳同时通过周期形状验证。"
                )
            else:
                chosen = option({"boundaryLoopId": loop_id}, "采用邻域实测通过的局部曲面拟合。")
            ev["parameterCandidates"] = [chosen]
        if (
            not repairable
            or len(loops) != 1
            or "local_symmetry_patch_v1" not in methods
            or (
                mesh.appearance
                and (
                    mesh.appearance.has_textures
                    or len(np.unique(mesh.appearance.material_ids)) != 1
                )
            )
        ):
            continue
        mirror = exact_mirror_choices(mesh, loop)
        if mirror:
            methods["mirror_patch_v1"]["parameterCandidates"] = mirror
        try:
            prior = measured_counterpart(mesh, loop)
        except ImportError:
            prior = None
        if prior is None:
            continue
        plane, donor, evidence = prior
        step = loop["sampling"]["edgeLengthMm"]["median"]
        gap = float(np.clip(step * 0.1, 0.05, 0.6))
        transition = float(np.clip(2 * step, 0.5, 20))
        bounds = {
            "localSymmetry.seamGapMm": bounded(0.05, min(2, gap * 2)),
            "localSymmetry.transitionMm": bounded(
                max(0.5, transition * 0.6), min(20, transition * 1.5)
            ),
            "localSymmetry.collarTension": bounded(0.5, 1),
        }
        settings = {"seamGapMm": gap, "transitionMm": transition, "collarTension": 1.0}
        local = methods["local_symmetry_patch_v1"]
        local["measuredPrior"] = evidence
        local["parameterCandidates"] = [
            option(
                {
                    "boundaryLoopId": loop_id,
                    "symmetryPlane": plane,
                    "donorRegion": donor,
                    "reconstructionMode": "RESEARCH_HYPOTHESIS",
                    "localSymmetry": settings,
                },
                "利用已观测横截面对估计局部反射面及取样区域，需核对实物对应关系。",
                bounds,
            )
        ]

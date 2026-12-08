"""Bounded geometry methods adapted from the verified project experiment.

Methods only receive the damaged canonical mesh and an explicitly approved prior.
"""
import numpy as np
from .mesh_core import Mesh, boundary_loops


def refine_interior(vertices, faces, boundary_count, max_edge=2.0):
    """Conforming shared-edge subdivision. Never split supplied boundary edges."""
    boundary = vertices[:boundary_count]
    boundary_spacing = float(np.linalg.norm(
        boundary - np.roll(boundary, -1, axis=0), axis=1).max())
    # A protected 20mm edge cannot belong to a triangle whose other two edges
    # both stay <=2mm. Refine at the supplied boundary sampling scale instead
    # of iterating toward an impossible target and exhausting the budget.
    # 0.75 * L is safely above the L/2 triangle-inequality lower bound.
    # Fine input boundaries therefore retain the original nominal 2mm target.
    max_edge = max(float(max_edge), boundary_spacing * .75)
    points = [p.copy() for p in vertices]
    faces = np.asarray(faces, np.int64)
    protected = {tuple(sorted((i, (i + 1) % boundary_count))) for i in range(boundary_count)}
    for _ in range(16):
        lookup = {}
        for f in faces:
            for a, b in [(f[0], f[1]), (f[1], f[2]), (f[2], f[0])]:
                key = tuple(sorted((int(a), int(b))))
                if key not in protected and key not in lookup and np.linalg.norm(points[a] - points[b]) > max_edge:
                    lookup[key] = len(points)
                    points.append((points[a] + points[b]) / 2)
                    if len(points) > 100_000:
                        raise ValueError("PATCH_REFINEMENT_BUDGET_EXCEEDED")
        if not lookup:
            return np.asarray(points), faces
        output = []
        for a, b, c in faces:
            ab, bc, ca = [lookup.get(tuple(sorted((int(x), int(y))))) for x, y in [(a, b), (b, c), (c, a)]]
            flags = (ab is not None, bc is not None, ca is not None)
            if flags == (False, False, False):
                output.append([a, b, c])
            elif flags == (True, False, False):
                output.extend([[a, ab, c], [ab, b, c]])
            elif flags == (False, True, False):
                output.extend([[a, b, bc], [a, bc, c]])
            elif flags == (False, False, True):
                output.extend([[a, b, ca], [ca, b, c]])
            elif flags == (True, True, False):
                output.extend([[a, ab, c], [ab, bc, c], [ab, b, bc]])
            elif flags == (True, False, True):
                output.extend([[a, ab, ca], [ab, b, c], [ab, c, ca]])
            elif flags == (False, True, True):
                output.extend([[a, b, ca], [b, bc, ca], [bc, c, ca]])
            else:
                output.extend([[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]])
        faces = np.asarray(output, np.int64)
        if len(faces) > 200_000:
            raise ValueError("PATCH_REFINEMENT_BUDGET_EXCEEDED")
    raise ValueError("PATCH_REFINEMENT_BUDGET_EXCEEDED")


def triangulate_simple_polygon(points):
    """Ear clipping retaining every supplied boundary vertex, including collinear ones."""
    area2 = np.sum(points[:, 0] * np.roll(points[:, 1], -1) - points[:, 1] * np.roll(points[:, 0], -1))
    sign = 1 if area2 > 0 else -1
    if abs(area2) < 1e-10:
        raise ValueError("BOUNDARY_PROJECTED_AREA_ZERO")
    remaining, faces = list(range(len(points))), []
    def cross(a, b):
        return a[0] * b[1] - a[1] * b[0]
    while len(remaining) > 3:
        found = False
        for position, current in enumerate(remaining):
            before, after = remaining[position - 1], remaining[(position + 1) % len(remaining)]
            a, b, c = points[[before, current, after]]
            if sign * cross(b - a, c - b) <= 1e-10:
                continue
            others = [i for i in remaining if i not in [before, current, after]]
            occupied = False
            for p in points[others]:
                tests = [sign * cross(b - a, p - a), sign * cross(c - b, p - b), sign * cross(a - c, p - c)]
                if min(tests) >= -1e-10:
                    occupied = True
                    break
            if occupied:
                continue
            faces.append([before, current, after])
            remaining.pop(position)
            found = True
            break
        if not found:
            raise ValueError("BOUNDARY_SELF_INTERSECTING_OR_TRIANGULATION_FAILED")
    if abs(cross(points[remaining[1]] - points[remaining[0]], points[remaining[2]] - points[remaining[0]])) < 1e-10:
        raise ValueError("BOUNDARY_TRIANGULATION_DEGENERATE")
    faces.append(remaining)
    return np.asarray(faces, np.int64)


class SurfaceFitRejected(ValueError):
    """A measured local surface prior did not meet its declared acceptance limits."""

    def __init__(self, code, fit=None):
        super().__init__(code)
        self.fit = fit or {}


def fit_boundary_surface(mesh, loop, strategy):
    """Measure a local prior without adding vertices/faces or changing input arrays.

    The returned flat coordinates and lifting function are reused only after approval.
    Fitting alone does not verify hidden shape truth or manufacture a candidate mesh.
    """
    if len(loop) > 2000:
        raise SurfaceFitRejected("BOUNDARY_TOO_COMPLEX")
    boundary = mesh.vertices[loop]
    if len(loop) < 3:
        raise SurfaceFitRejected("INVALID_BOUNDARY")
    if strategy == "planar":
        origin = boundary.mean(axis=0)
        _, _, vh = np.linalg.svd(boundary - origin, full_matrices=False)
        basis = vh[:2]
        residual = np.abs((boundary - origin) @ vh[2])
        fit = {
            "boundaryPlaneMaxResidualMm": float(residual.max()),
            "maxAllowedResidualMm": .02, "planeNormal": vh[2].tolist(),
            "planeOriginMm": origin.tolist(),
            "boundary_plane_max_residual_mm": float(residual.max()),
        }
        if residual.max() > .02:
            raise SurfaceFitRejected("PLANAR_FIT_RESIDUAL_EXCEEDED", fit)
        flat = (boundary - origin) @ basis.T
        def lift(uv):
            return origin + uv @ basis
    elif strategy == "cylinder":
        adjacent = np.flatnonzero(np.any(np.isin(mesh.faces, loop), axis=1))
        if len(adjacent) < 3:
            raise SurfaceFitRejected("CYLINDER_NEIGHBOUR_SUPPORT_INSUFFICIENT")
        t = mesh.vertices[mesh.faces[adjacent]]
        normals = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
        normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-30)
        _, singular, vh = np.linalg.svd(normals, full_matrices=False)
        fit = {"neighbourFaceCount": len(adjacent),
               "normalSingularValues": singular.tolist(), "maxAllowedResidualMm": .2,
               "maxAllowedArcDegrees": 180.0}
        if singular[0] <= 1e-10 or singular[1] / singular[0] < 1e-4:
            raise SurfaceFitRejected("CYLINDER_NEIGHBOUR_NORMAL_SPREAD_INSUFFICIENT", fit)
        axis = vh[-1]
        if axis[np.argmax(abs(axis))] < 0:
            axis = -axis
        fit["axis"] = axis.tolist()
        fit["normalAxisMaxAbsDot"] = float(np.abs(normals @ axis).max())
        if fit["normalAxisMaxAbsDot"] > .1:
            raise SurfaceFitRejected("CYLINDER_NEIGHBOUR_NORMAL_AXIS_INCONSISTENT", fit)
        helper = np.eye(3)[np.argmin(abs(axis))]
        u = np.cross(axis, helper)
        u /= np.linalg.norm(u)
        v = np.cross(axis, u)
        observed = mesh.vertices[np.unique(mesh.faces[adjacent])]
        xy = np.column_stack((observed @ u, observed @ v))
        coeff, _, rank, _ = np.linalg.lstsq(
            np.column_stack((2 * xy, np.ones(len(xy)))), (xy ** 2).sum(axis=1), rcond=None)
        if rank < 3:
            raise SurfaceFitRejected("CYLINDER_CIRCLE_FIT_UNDERDETERMINED", fit)
        center = coeff[:2]
        radius_squared = float(coeff[2] + center @ center)
        if not np.isfinite(radius_squared) or radius_squared <= 1e-10:
            raise SurfaceFitRejected("CYLINDER_FIT_DEGENERATE", fit)
        radius = float(np.sqrt(radius_squared))
        circle_error = np.abs(np.linalg.norm(xy - center, axis=1) - radius)
        fit.update(radiusMm=radius, axisPointMm=(center[0] * u + center[1] * v).tolist(),
                   maxRadialResidualMm=float(circle_error.max()),
                   rmsRadialResidualMm=float(np.sqrt(np.mean(circle_error ** 2))),
                   neighbourVertexCount=len(observed))
        if not np.all(np.isfinite(circle_error)) or circle_error.max() > .2:
            raise SurfaceFitRejected("CYLINDRICAL_FIT_RESIDUAL_EXCEEDED", fit)
        relative = np.column_stack((boundary @ u, boundary @ v)) - center
        angle = np.arctan2(relative[:, 1], relative[:, 0])
        reference = np.arctan2(np.sin(angle).mean(), np.cos(angle).mean())
        angle = reference + np.angle(np.exp(1j * (angle - reference)))
        fit["arcDegrees"] = float(np.degrees(np.ptp(angle)))
        if np.ptp(angle) >= np.pi:
            raise SurfaceFitRejected("CYLINDRICAL_ARC_AMBIGUOUS", fit)
        flat = np.column_stack((angle * radius, boundary @ axis))

        def lift(uv):
            angle = uv[:, 0] / radius
            return ((center[0] + radius * np.cos(angle))[:, None] * u
                    + (center[1] + radius * np.sin(angle))[:, None] * v
                    + uv[:, 1, None] * axis)

        fit.update(fitted_radius_mm=radius, fitted_axis=axis.tolist(),
                   neighbour_circle_max_residual_mm=float(circle_error.max()))
    else:
        raise SurfaceFitRejected("UNKNOWN_SURFACE_PRIOR")
    if abs(np.sum(flat[:, 0] * np.roll(flat[:, 1], -1) -
                  flat[:, 1] * np.roll(flat[:, 0], -1))) < 1e-10:
        raise SurfaceFitRejected("BOUNDARY_PROJECTED_AREA_ZERO", fit)
    return flat, lift, fit


def boundary_method_eligibility(mesh, loop):
    """Return measured eligibility, including failed-fit evidence, without repair."""
    result = {}
    for method, strategy in (("planar_patch_v1", "planar"),
                             ("cylindrical_patch_v1", "cylinder")):
        try:
            _, _, fit = fit_boundary_surface(mesh, loop, strategy)
            result[method] = {"eligible": True, "reasonCode": "LOCAL_SURFACE_PRIOR_MATCHED",
                              "fit": fit, "requiresHumanConfirmation": True,
                              "scope": "LOCAL_SURFACE_PRIOR_NOT_HIDDEN_SHAPE_TRUTH"}
        except SurfaceFitRejected as error:
            result[method] = {"eligible": False, "reasonCode": str(error),
                              "fit": error.fit, "requiresHumanConfirmation": True}
        except (ValueError, np.linalg.LinAlgError):
            result[method] = {"eligible": False, "reasonCode": "SURFACE_FIT_NUMERICAL_FAILURE",
                              "fit": {}, "requiresHumanConfirmation": True}
    result["mirror_patch_v1"] = {
        "eligible": False, "reasonCode": "CONFIRMED_SYMMETRY_PLANE_REQUIRED",
        "requiresUserPrior": True, "requiresHumanConfirmation": True,
    }
    result["local_symmetry_patch_v1"] = {
        "eligible": False, "reasonCode": "CONFIRMED_LOCAL_COUNTERPART_RESEARCH_PRIOR_REQUIRED",
        "requiresUserPrior": True, "requiresHumanConfirmation": True,
        "scope": "LOCAL_COUNTERPART_RESEARCH_HYPOTHESIS_NOT_PRECISE_ORIGINAL_RESTORATION",
    }
    try:
        from .freeform import freeform_eligibility
        result["freeform_patch_v1"] = freeform_eligibility(mesh, loop)
    except ImportError:
        result["freeform_patch_v1"] = {
            "eligible": False, "reasonCode": "FREEFORM_DEPENDENCIES_NOT_CONFIGURED",
            "requiresHumanConfirmation": True,
        }
    return result


def patch_surface(mesh, strategy, boundary_loop_id=None):
    loops = boundary_loops(mesh)
    if not loops:
        raise ValueError("NO_OPEN_BOUNDARY")
    if boundary_loop_id is None:
        if len(loops) != 1:
            raise ValueError("BOUNDARY_SELECTION_REQUIRED")
        loop = loops[0]
    else:
        identifiers = {f"B{index + 1:03d}": loop for index, loop in enumerate(loops)}
        if boundary_loop_id not in identifiers:
            raise ValueError("BOUNDARY_NOT_FOUND")
        loop = identifiers[boundary_loop_id]
    flat, lift, fit = fit_boundary_surface(mesh, loop, strategy)
    n = len(loop)
    # Keep the complete original boundary; a centroid fan fails on concave holes.
    # Reversed loop direction closes the observed surface with consistent winding.
    faces = triangulate_simple_polygon(flat)[:, ::-1]
    boundary_spacing = float(np.linalg.norm(flat - np.roll(flat, -1, axis=0), axis=1).max())
    fit["patchSampling"] = {
        "nominalInteriorEdgeTargetMm": 2.0,
        "effectiveInteriorEdgeTargetMm": max(2.0, boundary_spacing * .75),
        "boundaryParameterMaxEdgeMm": boundary_spacing,
        "boundaryFeasibilityRatio": .75,
        "boundaryEdgesPreserved": True,
        "metric": "FITTED_SURFACE_PARAMETER_MM",
        "policy": "RESPECT_UNSPLIT_BOUNDARY_FEASIBILITY",
    }
    flat_all, faces = refine_interior(flat.copy(), faces, n)
    new_vertices = lift(flat_all[n:])
    remap = np.concatenate((loop, np.arange(len(mesh.vertices), len(mesh.vertices) + len(new_vertices))))
    repaired = Mesh(np.vstack((mesh.vertices, new_vertices)), np.vstack((mesh.faces, remap[faces])))
    return repaired, fit


def mirror_surface(mesh, symmetry_plane):
    if not isinstance(symmetry_plane, dict) or symmetry_plane.get("source") not in ("user_confirmed", "measured_candidate"):
        raise ValueError("CONFIRMED_SYMMETRY_PLANE_REQUIRED")
    normal = np.asarray(symmetry_plane.get("normal"), dtype=float)
    offset = float(symmetry_plane.get("offsetMm", 0))
    if normal.shape != (3,) or not np.all(np.isfinite(normal)) or not np.isfinite(offset):
        raise ValueError("INVALID_SYMMETRY_PLANE")
    norm = np.linalg.norm(normal)
    if abs(norm - 1) > 1e-6:
        raise ValueError("SYMMETRY_NORMAL_MUST_BE_UNIT")
    # The confirmed normal points to the missing side.
    def key(v):
        return tuple(np.round(v, 7))
    def face_key(vertices):
        return tuple(sorted(key(v) for v in vertices))
    vertices = [v.copy() for v in mesh.vertices]
    mapping = {key(v): i for i, v in enumerate(vertices)}
    existing = {face_key(mesh.vertices[f]) for f in mesh.faces}
    reflected = mesh.vertices.copy()
    reflected -= 2 * (reflected @ normal - offset)[:, None] * normal
    patch_faces = []
    for f in mesh.faces:
        candidate = reflected[f[::-1]]
        canonical = face_key(candidate)
        if canonical in existing:
            continue
        # Only fill the confirmed positive-normal side; never rewrite observed geometry.
        if (candidate @ normal - offset).mean() <= 1e-8:
            raise ValueError("MIRROR_OBSERVED_GEOMETRY_ASYMMETRIC")
        face = []
        for p in candidate:
            k = key(p)
            if k not in mapping:
                mapping[k] = len(vertices)
                vertices.append(p.copy())
            face.append(mapping[k])
        patch_faces.append(face)
        existing.add(canonical)
    if not patch_faces:
        raise ValueError("NO_RECOVERABLE_MIRRORED_PATCH")
    return Mesh(np.asarray(vertices), np.vstack((mesh.faces, np.asarray(patch_faces, np.int64)))), {
        "symmetry_plane": {"normal": normal.tolist(), "offset_mm": offset},
        "plane_source": symmetry_plane["source"] + "; not inferred truth",
    }

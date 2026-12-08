"""Experimental local counterpart transfer, not a whole-object symmetry assertion.

Copies a complete observed counterpart beyond an approved cut plane, deforms only
the copied collar and bridges to the exact damaged boundary. The observed prefix
is immutable. The registered adapter restricts this to reviewed research hypotheses.
"""
import numpy as np
from scipy.interpolate import RBFInterpolator
import trimesh

from .mesh_core import Mesh, boundary_loops, topology
from .preprocessing import _largest_component
from .repair import patch_surface


def registered_local_symmetry(mesh, params):
    """Strict business adapter; historical standalone experiments stay unchanged."""
    if (not isinstance(params, dict)
            or set(params) - {"boundaryLoopId", "symmetryPlane", "reconstructionMode", "localSymmetry", "donorRegion"}
            or params.get("reconstructionMode") != "RESEARCH_HYPOTHESIS"
            or not isinstance(params.get("boundaryLoopId"), str)):
        raise ValueError("LOCAL_SYMMETRY_RESEARCH_SCOPE_REQUIRED")
    settings = params.get("localSymmetry", {})
    if not isinstance(settings, dict) or set(settings) - {"seamGapMm", "transitionMm", "collarTension"}:
        raise ValueError("INVALID_LOCAL_SYMMETRY_PARAMETERS")
    if mesh.appearance and (mesh.appearance.has_textures
                            or len(np.unique(mesh.appearance.material_ids)) != 1):
        raise ValueError("LOCAL_SYMMETRY_SINGLE_UNTEXTURED_MATERIAL_REQUIRED")
    result, fit = repair_local_symmetry(
        mesh, params["boundaryLoopId"], params.get("symmetryPlane"),
        seam_gap_mm=settings.get("seamGapMm", .5),
        transition_mm=settings.get("transitionMm", 6),
        collar_tension=settings.get("collarTension", 1),
        donor_region=params.get("donorRegion"))
    fit.update(registeredProductionStrategy=True, reconstructionMode="RESEARCH_HYPOTHESIS",
               executionScope="EXPERIMENTAL_REGISTERED_RESEARCH_ONLY",
               shapeAccuracy="NOT_EVALUATED",
               appearance="OBSERVED_SINGLE_MATERIAL_AND_FACE_UV_PRESERVED")
    return result, fit


def _fraction(points):
    lengths = np.linalg.norm(points - np.roll(points, -1, axis=0), axis=1)
    if lengths.min() < 1e-8:
        raise ValueError("LOCAL_SYMMETRY_REPEATED_BOUNDARY_POINT")
    return np.r_[0, np.cumsum(lengths)[:-1]] / lengths.sum()


def _sample(points, fraction, query):
    extended = np.r_[fraction, 1]
    closed = np.vstack((points, points[0]))
    return np.column_stack([np.interp(np.mod(query, 1), extended, closed[:, axis])
                            for axis in range(points.shape[1])])


def weld_copied_cut(vertices, faces):
    """Join arithmetic copies of newly sliced positions; never modify source mesh."""
    _, first, inverse = np.unique(np.round(vertices, 8), axis=0, return_index=True, return_inverse=True)
    vertices, faces = vertices[first], inverse[faces]
    keep = ((faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2])
            & (faces[:, 0] != faces[:, 2]))
    return Mesh(vertices, faces[keep])


def _tangents(mesh, loop, missing_normal):
    triangles = mesh.vertices[mesh.faces]
    fn = np.cross(triangles[:, 1]-triangles[:, 0], triangles[:, 2]-triangles[:, 0])
    vn = np.zeros_like(mesh.vertices)
    for corner in range(3):
        np.add.at(vn, mesh.faces[:, corner], fn)
    p = mesh.vertices[loop]
    edge_t = np.roll(p, -1, axis=0)-np.roll(p, 1, axis=0)
    tangent = np.cross(edge_t, vn[loop])
    tangent /= np.maximum(np.linalg.norm(tangent, axis=1, keepdims=True), 1e-30)
    dot = tangent @ missing_normal
    tangent[dot < 0] *= -1
    tangent /= np.maximum(np.abs(dot[:, None]), .2)
    # Keep axial parameter monotone even where a crease cannot be matched exactly.
    tangent += (1-tangent @ missing_normal)[:, None]*missing_normal
    return tangent


def _zipper(target_ids, target_t, donor_ids, donor_t):
    m, n = len(target_ids), len(donor_ids)
    bridge, i, j = [], 0, -1
    while i < m or j < n-1:
        ti, dj = int(target_ids[i % m]), int(donor_ids[j % n])
        next_t = target_t[(i+1) % m]+(i+1)//m if i < m else np.inf
        next_d = donor_t[j+1] if j < n-1 else np.inf
        if next_t <= next_d:
            bridge.append([ti, dj, int(target_ids[(i+1) % m])])
            i += 1
        else:
            bridge.append([ti, dj, int(donor_ids[(j+1) % n])])
            j += 1
    return bridge


def repair_local_symmetry(mesh, boundary_id, plane, *, seam_gap_mm=1.5, transition_mm=6,
                          collar_tension=1.0, donor_region=None):
    if ((mesh.appearance is not None and mesh.appearance.has_textures) or len(mesh.faces) > 500_000
            or len(mesh.vertices) > 250_000):
        raise ValueError("LOCAL_SYMMETRY_GEOMETRY_ONLY_OR_SIZE_LIMIT")
    if not isinstance(plane, dict) or plane.get("source") not in ("user_confirmed", "measured_candidate"):
        raise ValueError("CONFIRMED_LOCAL_SYMMETRY_PLANE_REQUIRED")
    normal = np.asarray(plane.get("normal"), dtype=float)
    offset = plane.get("offsetMm")
    if (normal.shape != (3,) or not np.all(np.isfinite(normal))
            or abs(np.linalg.norm(normal)-1) > 1e-6
            or type(offset) not in (int, float) or not np.isfinite(offset)
            or type(seam_gap_mm) not in (int, float) or not .05 <= seam_gap_mm <= 2
            or type(transition_mm) not in (int, float) or not .5 <= transition_mm <= 20
            or type(collar_tension) not in (int, float) or not 0 <= collar_tension <= 1):
        raise ValueError("INVALID_LOCAL_SYMMETRY_PRIOR")
    loops = {f"B{i+1:03d}": loop for i, loop in enumerate(boundary_loops(mesh))}
    if boundary_id not in loops:
        raise ValueError("LOCAL_SYMMETRY_EXPLICIT_BOUNDARY_REQUIRED")
    target_ids = loops[boundary_id]
    if not 6 <= len(target_ids) <= 1500:
        raise ValueError("LOCAL_SYMMETRY_BOUNDARY_LIMIT")
    target = mesh.vertices[target_ids]
    origin = target.mean(axis=0)
    # A first accepted scope is an exposed limb cut approximately perpendicular to
    # the approved symmetry direction. Arbitrary nonplanar sockets are not assumed.
    cut = float(origin @ normal)
    residual = float(np.abs((target-origin) @ normal).max())
    if residual > .2 or cut-offset <= .5:
        raise ValueError("LOCAL_SYMMETRY_CUT_PLANE_NOT_SUPPORTED")
    source_stats = topology(mesh)
    if (source_stats["nonmanifold_edges"] or source_stats["degenerate_faces"]
            or not source_stats["consistent_winding"]):
        raise ValueError("LOCAL_SYMMETRY_INVALID_SOURCE_TOPOLOGY")
    reflected = mesh.vertices - 2*(mesh.vertices @ normal-offset)[:, None]*normal
    vertices, faces, _ = trimesh.intersections.slice_faces_plane(
        reflected, mesh.faces[:, ::-1], plane_normal=normal, plane_origin=origin)
    # Adjacent faces calculate a new cut vertex separately; join arithmetic copies
    # in the derived donor only. The observed input prefix remains byte-for-byte.
    vertices = np.asarray(vertices)
    faces = np.asarray(faces)
    donor = weld_copied_cut(vertices, faces)
    if not len(donor.faces) or len(donor.faces) > 100_000:
        raise ValueError("LOCAL_SYMMETRY_COUNTERPART_MISSING_OR_TOO_LARGE")
    provenance = None
    if donor_region is None:
        donor, _, removed = _largest_component(donor)
    else:
        from .donor_region import select_donor
        donor, removed, provenance = select_donor(donor, donor_region, normal, offset)
    donor_loops = boundary_loops(donor)
    sealed_cuts = 0
    if 1 < len(donor_loops) <= 4:
        # A cut may intersect a small folded finger twice on the copied counterpart.
        # Seal only minor planar cuts on the derived copy, never on the observed
        # damaged input. Larger unmatched sockets are evidence against this prior.
        lengths = [np.linalg.norm(donor.vertices[loop]-np.roll(donor.vertices[loop], -1, axis=0), axis=1).sum()
                   for loop in donor_loops]
        primary = int(np.argmax(lengths))
        for index, loop in enumerate(donor_loops):
            if index == primary:
                continue
            if lengths[index] > lengths[primary]*.15:
                raise ValueError("LOCAL_SYMMETRY_UNMATCHED_COUNTERPART_SOCKETS")
            current_loops = boundary_loops(donor)
            current = next((i for i, item in enumerate(current_loops) if set(item) == set(loop)), None)
            if current is None:
                raise ValueError("LOCAL_SYMMETRY_DONOR_CUT_CHANGED")
            donor, _ = patch_surface(donor, "planar", f"B{current+1:03d}")
            sealed_cuts += 1
        donor_loops = boundary_loops(donor)
    if len(donor_loops) != 1 or not 6 <= len(donor_loops[0]) <= 1500:
        raise ValueError("LOCAL_SYMMETRY_COUNTERPART_NOT_SINGLE_OPEN_PART")
    donor_ids = donor_loops[0][::-1]
    # Orthogonal chart is used only to map collar displacements. The copied full
    # 3D appendage can fold, curve and have detail; it is not a heightfield fill.
    helper = np.eye(3)[np.argmin(np.abs(normal))]
    u = np.cross(normal, helper)
    u /= np.linalg.norm(u)
    v = np.cross(normal, u)
    basis = np.array([u, v])
    target_uv = (target-origin) @ basis.T
    donor_uv = (donor.vertices[donor_ids]-origin) @ basis.T
    def signed_area(points):
        return float(np.sum(points[:, 0]*np.roll(points[:, 1], -1)
                            - points[:, 1]*np.roll(points[:, 0], -1)))
    if signed_area(target_uv)*signed_area(donor_uv) <= 0:
        raise ValueError("LOCAL_SYMMETRY_COUNTERPART_ORIENTATION_MISMATCH")
    target_t, donor_t = _fraction(target_uv), _fraction(donor_uv)
    phases = np.arange(128)/128
    costs = [np.mean(np.sum((_sample(target_uv, target_t, donor_t+phase)-donor_uv)**2, axis=1))
             for phase in phases]
    phase = float(phases[int(np.argmin(costs))])
    matched = _sample(target_uv, target_t, donor_t+phase)
    displacement = matched-donor_uv
    diameter = float(np.linalg.norm(np.ptp(target_uv, axis=0)))
    if (not np.isfinite(diameter) or diameter < .1
            or np.linalg.norm(displacement, axis=1).max() > diameter*.5):
        raise ValueError("LOCAL_SYMMETRY_COUNTERPART_MISMATCH")
    # A dense ring solve has a hard budget; interpolation includes every boundary
    # sample and never reads any missing-side reference file.
    if len(donor_ids) > 768:
        raise ValueError("LOCAL_SYMMETRY_COLLAR_SOLVE_BUDGET")
    warp = RBFInterpolator(donor_uv/diameter, displacement, kernel="thin_plate_spline",
                           degree=1, smoothing=1e-8)
    axial = (donor.vertices-origin) @ normal
    fade = np.exp(-np.maximum(axial, 0)**2/transition_mm**2)
    changes = np.zeros_like(donor.vertices)
    close = fade > 1e-5
    for start in range(0, np.count_nonzero(close), 2048):
        selected = np.flatnonzero(close)[start:start+2048]
        delta_uv = warp(((donor.vertices[selected]-origin) @ basis.T)/diameter)
        changes[selected] = delta_uv @ basis * fade[selected, None]
    axial_change = (seam_gap_mm*np.exp(-np.maximum(axial, 0)/transition_mm))[:, None]*normal
    old_tri = donor.vertices[donor.faces]
    old_n = np.cross(old_tri[:, 1]-old_tri[:, 0], old_tri[:, 2]-old_tri[:, 0])
    attempts = []
    for warp_strength in (1.0, .5, .25, 0.0):
        change = changes*warp_strength+axial_change
        deformed = donor.vertices+change
        new_tri = deformed[donor.faces]
        new_n = np.cross(new_tri[:, 1]-new_tri[:, 0], new_tri[:, 2]-new_tri[:, 0])
        flipped = int(np.count_nonzero(np.einsum("ij,ij->i", old_n, new_n) <= 0))
        attempts.append({"warpStrength": warp_strength, "flippedFaceCount": flipped})
        if not flipped:
            changes = change
            break
    else:
        raise ValueError("LOCAL_SYMMETRY_COLLAR_WARP_FACE_FLIP")
    shift = len(mesh.vertices)
    donor_order = np.argsort(np.mod(donor_t+phase, 1), kind="stable")
    ordered_ids = donor_ids[donor_order]+shift
    ordered_t = np.mod(donor_t[donor_order]+phase, 1)
    # A Hermite collar matches the observed-side tangent instead of stitching two
    # mismatched contours with a steep single strip. Only added rings are changed.
    source_tangent = _tangents(mesh, target_ids, normal)
    deformed_mesh = Mesh(deformed, donor.faces)
    donor_tangent = _tangents(deformed_mesh, donor_ids, normal)[donor_order]
    donor_points = deformed[donor_ids[donor_order]]
    extended_t = np.r_[ordered_t[-1]-1, ordered_t, ordered_t[0]+1]
    def interpolate(values):
        extended = np.vstack((values[-1], values, values[0]))
        return np.column_stack([np.interp(target_t, extended_t, extended[:, axis]) for axis in range(3)])
    end_points, end_tangent = interpolate(donor_points), interpolate(donor_tangent)
    source_tangent = normal+collar_tension*(source_tangent-normal)
    end_tangent = normal+collar_tension*(end_tangent-normal)
    rings = []
    bridge = []
    last_ring = target_ids
    for ring_index, t in enumerate((.05, .1, .2, .4, .6, .8, .9, .95)):
        points = ((2*t**3-3*t*t+1)*target + (t**3-2*t*t+t)*seam_gap_mm*source_tangent
                  + (-2*t**3+3*t*t)*end_points + (t**3-t*t)*seam_gap_mm*end_tangent)
        ring_ids = np.arange(shift+len(deformed)+ring_index*len(target_ids),
                             shift+len(deformed)+(ring_index+1)*len(target_ids))
        rings.append(points)
        bridge.extend(_zipper(last_ring, target_t, ring_ids, target_t))
        last_ring = ring_ids
    bridge.extend(_zipper(last_ring, target_t, ordered_ids, ordered_t))
    candidate = Mesh(np.vstack((mesh.vertices, deformed, *rings)),
                     np.vstack((mesh.faces, donor.faces+shift, np.asarray(bridge, dtype=np.int64))))
    after = topology(candidate)
    if (after["nonmanifold_edges"] or after["degenerate_faces"]
            or not after["consistent_winding"]
            or after["boundary_edges"] != source_stats["boundary_edges"]-len(target_ids)):
        raise ValueError("LOCAL_SYMMETRY_JOIN_TOPOLOGY_FAILED")
    return candidate, {
        "method": "LOCAL_OBSERVED_COUNTERPART_CUT_WARP_AND_ZIPPER_JOIN",
        "experimental": True, "registeredProductionStrategy": False,
        "source": "OBSERVED_OPPOSITE_PART_IN_DAMAGED_INPUT",
        **({"donorProvenance": provenance} if provenance else {}),
        "symmetryPlane": plane, "boundaryLoopId": boundary_id,
        "cutPlaneOffsetMm": cut, "cutPlaneMaxResidualMm": residual,
        "donorVertexCount": len(donor.vertices), "donorFaceCount": len(donor.faces),
        "removedOtherDonorComponentFaceCount": removed, "bridgeFaceCount": len(bridge),
        "minorPlanarCutsSealedOnCopiedDonorOnly": sealed_cuts,
        "phase": phase, "collarMaximumWarpMm": float(np.linalg.norm(changes, axis=1).max()),
        "collarWarpAttempts": attempts, "acceptedWarpStrength": warp_strength,
        "seamGapMm": seam_gap_mm, "transitionMm": transition_mm,
        "hermiteTransitionRingCount": len(rings),
        "collarTension": collar_tension,
        "usesGroundTruth": False, "shapeAccuracy": "NOT_EVALUATED",
        "observedVerticesMaxDeltaMm": 0, "observedFacesPreserved": True,
        "appearance": "GEOMETRY_EXPERIMENT_NON_TEXTURED_MATERIAL_NOT_COPIED",
        "limitation": "LOCAL_SYMMETRY_HYPOTHESIS_NOT_ARBITRARY_ANATOMICAL_GENERATION",
    }

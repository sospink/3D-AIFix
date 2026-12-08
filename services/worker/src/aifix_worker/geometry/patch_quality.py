"""Bounded local patch diagnostics; explicitly excludes global manufacture claims."""
import numpy as np

from .quality import distribution

PAIR_BUDGET = 150_000


def _triangles_intersect(a, b, tolerance=1e-8):
    """Separating-axis tests, including in-plane axes for coplanar triangles."""
    ea = np.roll(a, -1, axis=1) - a
    eb = np.roll(b, -1, axis=1) - b
    na, nb = np.cross(ea[:, 0], ea[:, 1]), np.cross(eb[:, 0], eb[:, 1])
    axes = [na, nb]
    axes += [np.cross(ea[:, i], eb[:, j]) for i in range(3) for j in range(3)]
    axes += [np.cross(na, ea[:, i]) for i in range(3)]
    axes += [np.cross(nb, eb[:, i]) for i in range(3)]
    hit = np.ones(len(a), dtype=bool)
    # Translate first to avoid precision loss on large world offsets.
    b, a = b - a[:, :1], a - a[:, :1]
    for axis in axes:
        norm = np.linalg.norm(axis, axis=1)
        axis = axis / np.maximum(norm[:, None], 1e-30)
        pa = np.einsum("nvi,ni->nv", a, axis)
        pb = np.einsum("nvi,ni->nv", b, axis)
        separate = (pa.max(axis=1) < pb.min(axis=1) - tolerance) | (
            pb.max(axis=1) < pa.min(axis=1) - tolerance)
        hit &= ~((norm > 1e-15) & separate)
    return hit


def local_patch_quality(source, candidate, pair_budget=PAIR_BUDGET):
    if len(candidate.faces) > 200_000 and len(candidate.faces) > len(source.faces):
        added = candidate.vertices[candidate.faces[len(source.faces):]]
        minimum, maximum = added.min(axis=(0, 1))-1e-8, added.max(axis=(0, 1))+1e-8
        original = source.vertices[source.faces]
        selected = np.all(original.max(axis=1) >= minimum, axis=1) & np.all(
            original.min(axis=1) <= maximum, axis=1)
        small_source = source.faces[selected]
        if len(small_source)+len(added) <= 200_000:
            from .mesh_core import Mesh
            scope_source = Mesh(source.vertices, small_source)
            scope_candidate = Mesh(candidate.vertices, np.vstack((
                small_source, candidate.faces[len(source.faces):])))
            result = local_patch_quality(scope_source, scope_candidate, pair_budget)
            result["sourceBroadphaseScope"] = "ALL_SOURCE_FACES_OVERLAPPING_ADDED_PATCH_AABB"
            result["fullSourceFaceCount"] = len(source.faces)
            result["selectedSourceFaces"] = len(small_source)
            return result
    if len(candidate.faces) > 200_000:
        return {
            "seam": {"status": "NOT_EVALUATED", "normalAngleDegrees": distribution([]),
                     "reviewRecommended": True, "reasonCode": "LOCAL_QUALITY_FACE_BUDGET"},
            "localIntersection": {"status": "NOT_EVALUATED", "testedPairCount": 0,
                                  "intersectionCount": 0, "pairBudget": pair_budget,
                                  "reasonCode": "LOCAL_QUALITY_FACE_BUDGET",
                                  "globalSelfIntersectionEvaluated": False},
            "sampledClearance": {"status": "NOT_EVALUATED", "wallThicknessEvaluated": False,
                                 "reasonCode": "LOCAL_QUALITY_FACE_BUDGET"},
        }
    count = len(source.faces)
    faces = candidate.faces
    triangles = candidate.vertices[faces]
    raw_normals = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
    normals = raw_normals / np.maximum(np.linalg.norm(raw_normals, axis=1, keepdims=True), 1e-30)
    edge_faces = {}
    for face_id, face in enumerate(faces):
        for a, b in zip(face, np.roll(face, -1)):
            edge_faces.setdefault(tuple(sorted((int(a), int(b)))), []).append(face_id)
    seam_angles, patch_angles = [], []
    for adjacent in edge_faces.values():
        if len(adjacent) != 2:
            continue
        a, b = adjacent
        if b < count:
            continue
        angle = float(np.degrees(np.arccos(np.clip(normals[a] @ normals[b], -1, 1))))
        (seam_angles if a < count else patch_angles).append(angle)
    seam = {"status": "EVALUATED" if seam_angles else "NOT_EVALUATED",
            "edgeCount": len(seam_angles), "normalAngleDegrees": distribution(seam_angles),
            "patchInteriorNormalAngleDegrees": distribution(patch_angles),
            "scope": "DIHEDRAL_ANGLE_PROXY_NOT_CONTINUOUS_CURVATURE_OR_TRUE_SHAPE",
            "reviewRecommended": bool(seam_angles and np.quantile(seam_angles, .95) > 45)}
    collisions = {"status": "NOT_EVALUATED", "scope": "NONADJACENT_PAIRS_INVOLVING_ADDED_PATCH",
                  "excluded": "PAIRS_SHARING_ANY_VERTEX_AND_ORIGINAL_VS_ORIGINAL",
                  "pairBudget": pair_budget, "testedPairCount": 0, "intersectionCount": 0,
                  "globalSelfIntersectionEvaluated": False}
    clearance = {"status": "NOT_EVALUATED",
                 "scope": "SAMPLED_PATCH_CENTROIDS_TO_UP_TO_8_NEAREST_NONADJACENT_FACE_CENTRES",
                 "wallThicknessEvaluated": False}
    try:
        from scipy.spatial import cKDTree
        from trimesh.triangles import closest_point
    except ImportError:
        collisions["reasonCode"] = "SCIPY_NOT_CONFIGURED"
        return {"seam": seam, "localIntersection": collisions, "sampledClearance": clearance}
    centres = triangles.mean(axis=1)
    radius = np.linalg.norm(triangles - centres[:, None], axis=2).max(axis=1)
    tree = cKDTree(centres)
    lower, upper = triangles.min(axis=1), triangles.max(axis=1)
    tested, intersections = 0, 0
    examples = []
    complete = True
    maximum_radius = float(radius.max())
    for current in range(count, len(faces)):
        nearby = np.asarray(tree.query_ball_point(centres[current], radius[current] + maximum_radius + 1e-8),
                            dtype=np.int64)
        nearby = nearby[nearby < current]
        if not len(nearby):
            continue
        overlap = np.all(lower[nearby] <= upper[current] + 1e-8, axis=1) & np.all(
            upper[nearby] >= lower[current] - 1e-8, axis=1)
        nearby = nearby[overlap]
        nearby = nearby[~np.any(faces[nearby, :, None] == faces[current, None, :], axis=(1, 2))]
        if tested + len(nearby) > pair_budget:
            complete = False
            break
        for start in range(0, len(nearby), 2048):
            chunk = nearby[start:start + 2048]
            hit = _triangles_intersect(np.broadcast_to(triangles[current], (len(chunk), 3, 3)),
                                       triangles[chunk])
            intersections += int(np.count_nonzero(hit))
            for other in chunk[hit][:max(0, 8-len(examples))]:
                examples.append([int(current), int(other)])
        tested += len(nearby)
    collisions.update(status="FAIL" if intersections else "PASS" if complete else "INCOMPLETE",
                      testedPairCount=tested, intersectionCount=intersections,
                      allEligiblePairsChecked=complete, exampleFacePairs=examples,
                      faceIndexSpace="QUALITY_SCOPE_MESH")
    # Separate sampled clearance from intersections. A positive sample is never
    # reported as a lower bound or a true wall thickness.
    sample = np.linspace(count, len(faces) - 1, min(256, len(faces) - count), dtype=int)
    gaps = []
    for current in sample:
        _, near = tree.query(centres[current], k=min(32, len(faces)))
        near = np.atleast_1d(near)
        near = near[~np.any(faces[near, :, None] == faces[current, None, :], axis=(1, 2))][:8]
        if len(near):
            points = closest_point(triangles[near], np.repeat(centres[current][None], len(near), axis=0))
            gaps.append(float(np.linalg.norm(points - centres[current], axis=1).min()))
    clearance.update(status="EVALUATED" if gaps else "NOT_EVALUATED",
                     sampleCount=len(gaps), distanceMm=distribution(gaps),
                     isGuaranteedMinimum=False, isWallThickness=False)
    return {"seam": seam, "localIntersection": collisions, "sampledClearance": clearance}

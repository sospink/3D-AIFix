"""Explicit derived mesh preparation with measured changes, never scan denoising truth."""
from collections import deque

import numpy as np

from .mesh_core import Mesh, topology
from .quality import mesh_input_quality

FIELDS = {"keepLargestComponent", "repairWinding", "smoothingIterations", "smoothingLambda",
          "targetFaces", "denoiseIterations", "maxDisplacementMm", "featureAngleDegrees",
          "rotationDegrees"}


def validate_parameters(value):
    if not isinstance(value, dict) or set(value) - FIELDS:
        raise ValueError("INVALID_PREPROCESSING_PARAMETERS")
    result = {"keepLargestComponent": False, "repairWinding": False,
              "smoothingIterations": 0, "smoothingLambda": 0.0}
    result.update(value)
    if any(type(result[key]) is not bool for key in ("keepLargestComponent", "repairWinding")):
        raise ValueError("INVALID_PREPROCESSING_PARAMETERS")
    if type(result["smoothingIterations"]) is not int or not 0 <= result["smoothingIterations"] <= 5:
        raise ValueError("INVALID_PREPROCESSING_PARAMETERS")
    strength = result["smoothingLambda"]
    if type(strength) not in (int, float) or not np.isfinite(strength) or not 0 <= strength <= .5:
        raise ValueError("INVALID_PREPROCESSING_PARAMETERS")
    if "targetFaces" in result and (
            type(result["targetFaces"]) is not int or not 4 <= result["targetFaces"] <= 500_000):
        raise ValueError("INVALID_PREPROCESSING_PARAMETERS")
    if type(result.get("denoiseIterations", 0)) is not int or not 0 <= result.get("denoiseIterations", 0) <= 5:
        raise ValueError("INVALID_PREPROCESSING_PARAMETERS")
    for key, default, minimum, maximum in (
        ("maxDisplacementMm", .2, .001, 2), ("featureAngleDegrees", 35, 10, 80),
    ):
        item = result.get(key, default)
        if type(item) not in (int, float) or not np.isfinite(item) or not minimum <= item <= maximum:
            raise ValueError("INVALID_PREPROCESSING_PARAMETERS")
    rotation = result.get("rotationDegrees", [0, 0, 0])
    if (not isinstance(rotation, list) or len(rotation) != 3
            or any(type(item) not in (int, float) or not np.isfinite(item) or abs(item) > 180
                   for item in rotation)):
        raise ValueError("INVALID_PREPROCESSING_PARAMETERS")
    return result


def _copy(mesh):
    appearance = (mesh.appearance.with_faces(mesh.appearance.face_uv.copy(),
                                             mesh.appearance.material_ids.copy())
                  if mesh.appearance else None)
    return Mesh(mesh.vertices.copy(), mesh.faces.copy(), appearance)


def _compact(mesh):
    used, inverse = np.unique(mesh.faces, return_inverse=True)
    mapping = np.full(len(mesh.vertices), -1, dtype=np.int64)
    mapping[used] = np.arange(len(used))
    return Mesh(mesh.vertices[used], inverse.reshape(-1, 3), mesh.appearance), mapping


def _edge_data(mesh):
    directed = mesh.faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2)
    edges, inverse, counts = np.unique(np.sort(directed, axis=1), axis=0,
                                      return_inverse=True, return_counts=True)
    return directed, edges, inverse, counts


def _largest_component(mesh):
    parent = np.arange(len(mesh.vertices))

    def root(index):
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    _, edges, _, _ = _edge_data(mesh)
    for a, b in edges:
        ra, rb = root(int(a)), root(int(b))
        if ra != rb:
            parent[rb] = ra
    face_component = np.asarray([root(int(face[0])) for face in mesh.faces])
    identifiers, counts = np.unique(face_component, return_counts=True)
    # Largest means most triangles, deterministic on a tie; not the largest
    # real-world object or a claim that other components were scan noise.
    selected = identifiers[np.argmax(counts)]
    keep = face_component == selected
    if np.all(keep):
        return mesh, np.arange(len(mesh.vertices)), 0
    filtered = Mesh(mesh.vertices, mesh.faces[keep],
                    mesh.appearance.subset(keep) if mesh.appearance else None)
    compact, mapping = _compact(filtered)
    return compact, mapping, int(np.count_nonzero(~keep))


def _repair_winding(mesh):
    directed, _, inverse, counts = _edge_data(mesh)
    if np.any(counts > 2):
        raise ValueError("PREPROCESS_WINDING_NONMANIFOLD_INPUT")
    order = np.argsort(inverse, kind="stable")
    starts = np.r_[0, np.cumsum(counts)[:-1]]
    shared = starts[counts == 2]
    pairs = np.column_stack((order[shared], order[shared + 1]))
    # Compact face adjacency, avoiding a Python object for every edge.
    neighbours = [[] for _ in range(len(mesh.faces))]
    for a, b in pairs:
        face_a, face_b = int(a // 3), int(b // 3)
        same = bool(np.array_equal(directed[a], directed[b]))
        neighbours[face_a].append((face_b, same))
        neighbours[face_b].append((face_a, same))
    flips = np.full(len(mesh.faces), -1, dtype=np.int8)
    for seed in range(len(mesh.faces)):
        if flips[seed] != -1:
            continue
        flips[seed] = 0
        queue = deque([seed])
        while queue:
            face = queue.popleft()
            for neighbour, same in neighbours[face]:
                expected = int(flips[face]) ^ int(same)
                if flips[neighbour] == -1:
                    flips[neighbour] = expected
                    queue.append(neighbour)
                elif flips[neighbour] != expected:
                    raise ValueError("PREPROCESS_NON_ORIENTABLE_SURFACE")
    selected = flips == 1
    mesh.faces[selected] = mesh.faces[selected][:, [0, 2, 1]]
    if mesh.appearance:
        mesh.appearance.face_uv[selected] = mesh.appearance.face_uv[selected][:, [0, 2, 1]]
    return int(np.count_nonzero(selected))


def _protected_vertices(mesh, include_uv=False):
    _, edges, inverse, counts = _edge_data(mesh)
    protected = np.zeros(len(mesh.vertices), dtype=bool)
    protected[np.unique(edges[counts != 2])] = True
    if mesh.appearance:
        order = np.argsort(inverse, kind="stable")
        starts = np.r_[0, np.cumsum(counts)[:-1]]
        shared = starts[counts == 2]
        a, b = order[shared] // 3, order[shared + 1] // 3
        material_edges = edges[counts == 2][
            mesh.appearance.material_ids[a] != mesh.appearance.material_ids[b]]
        protected[np.unique(material_edges)] = True
        if include_uv:
            minimum = np.full((len(mesh.vertices), 2), np.inf)
            maximum = np.full((len(mesh.vertices), 2), -np.inf)
            np.minimum.at(minimum, mesh.faces.reshape(-1), mesh.appearance.face_uv.reshape(-1, 2))
            np.maximum.at(maximum, mesh.faces.reshape(-1), mesh.appearance.face_uv.reshape(-1, 2))
            referenced = np.isfinite(minimum).all(axis=1)
            protected[referenced & (np.max(maximum - minimum, axis=1) > 1e-6)] = True
    return edges, protected


def _safe_topology(before, candidate):
    after = topology(candidate)
    return (after["faces"] >= 4
            and after["nonmanifold_edges"] <= before["nonmanifold_edges"]
            and after["degenerate_faces"] <= before["degenerate_faces"]
            and after["components"] == before["components"]
            and after["boundary_edges"] == before["boundary_edges"]
            and (not before["consistent_winding"] or after["consistent_winding"])
            and (not before["watertight"] or after["watertight"]))


def _smooth(mesh, iterations, strength):
    if not iterations or not strength:
        return 0
    edges, protected = _protected_vertices(mesh)
    degree = np.bincount(edges.reshape(-1), minlength=len(mesh.vertices))
    movable = ~protected & (degree > 0)
    before = topology(mesh)
    for _ in range(iterations):
        total = np.zeros_like(mesh.vertices)
        np.add.at(total, edges[:, 0], mesh.vertices[edges[:, 1]])
        np.add.at(total, edges[:, 1], mesh.vertices[edges[:, 0]])
        candidate = mesh.vertices.copy()
        candidate[movable] += strength * (total[movable] / degree[movable, None] - candidate[movable])
        old_tri = mesh.vertices[mesh.faces]
        new_tri = candidate[mesh.faces]
        old_normal = np.cross(old_tri[:, 1] - old_tri[:, 0], old_tri[:, 2] - old_tri[:, 0])
        new_normal = np.cross(new_tri[:, 1] - new_tri[:, 0], new_tri[:, 2] - new_tri[:, 0])
        if np.any(np.einsum("ij,ij->i", old_normal, new_normal) <= 0):
            raise ValueError("PREPROCESS_SMOOTHING_FACE_FLIP")
        prepared = Mesh(candidate, mesh.faces, mesh.appearance)
        if not _safe_topology(before, prepared):
            raise ValueError("PREPROCESS_SMOOTHING_INVALID_TOPOLOGY")
        mesh.vertices = candidate
    return int(np.count_nonzero(movable))


def _denoise(mesh, iterations, budget, feature_angle):
    """Normal-direction bilateral fairing; pins seams, creases and all open edges.

    The displacement budget is cumulative from the input to this operation.
    This measures movement, not whether a scanner's physical noise was removed.
    """
    edges, protected = _protected_vertices(mesh, include_uv=True)
    directed, _, inverse, counts = _edge_data(mesh)
    order = np.argsort(inverse, kind="stable")
    starts = np.r_[0, np.cumsum(counts)[:-1]][counts == 2]
    pairs = np.column_stack((order[starts] // 3, order[starts + 1] // 3))
    original = mesh.vertices.copy()
    initial = topology(mesh)
    for _ in range(iterations):
        triangles = mesh.vertices[mesh.faces]
        raw_normals = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
        face_normals = raw_normals / np.maximum(np.linalg.norm(raw_normals, axis=1, keepdims=True), 1e-30)
        sharp = np.einsum("ij,ij->i", face_normals[pairs[:, 0]], face_normals[pairs[:, 1]]) < np.cos(np.radians(feature_angle))
        protected[np.unique(edges[counts == 2][sharp])] = True
        normals = np.zeros_like(mesh.vertices)
        for corner in range(3):
            np.add.at(normals, mesh.faces[:, corner], raw_normals)
        normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-30)
        source = np.r_[edges[:, 0], edges[:, 1]]
        neighbour = np.r_[edges[:, 1], edges[:, 0]]
        delta = mesh.vertices[neighbour] - mesh.vertices[source]
        spacing = max(float(np.median(np.linalg.norm(delta, axis=1))), 1e-12)
        height = np.einsum("ij,ij->i", delta, normals[source])
        weights = np.exp(-np.sum(delta**2, axis=1) / (2 * spacing**2)
                         - height**2 / (2 * max(budget, spacing * .25, 1e-6)**2))
        total = np.bincount(source, weights=weights, minlength=len(original))
        displacement = np.bincount(source, weights=weights * height, minlength=len(original))
        proposed = mesh.vertices + .5 * (displacement / np.maximum(total, 1e-30))[:, None] * normals
        change = proposed - original
        change *= np.minimum(1, budget / np.maximum(np.linalg.norm(change, axis=1), 1e-30))[:, None]
        proposed = original + change
        proposed[protected] = original[protected]
        new_tri = proposed[mesh.faces]
        new_normals = np.cross(new_tri[:, 1] - new_tri[:, 0], new_tri[:, 2] - new_tri[:, 0])
        if np.any(np.einsum("ij,ij->i", raw_normals, new_normals) <= 0):
            raise ValueError("PREPROCESS_DENOISE_FACE_FLIP")
        candidate = Mesh(proposed, mesh.faces, mesh.appearance)
        if not _safe_topology(initial, candidate):
            raise ValueError("PREPROCESS_DENOISE_INVALID_TOPOLOGY")
        mesh.vertices = proposed
    return {"operation": "FEATURE_PRESERVING_BILATERAL_FAIRING", "iterations": iterations,
            "maxDisplacementMm": budget, "featureAngleDegrees": feature_angle,
            "protectedVertexCount": int(np.count_nonzero(protected)),
            "actualMaxDisplacementMm": float(np.linalg.norm(mesh.vertices - original, axis=1).max(initial=0)),
            "boundaryMaterialUvAndSharpVerticesPinned": True, "noiseRemovalVerified": False}


def _cluster(mesh, cell_size, protected):
    keys = np.column_stack((
        np.floor((mesh.vertices - mesh.vertices.min(axis=0)) / cell_size).astype(np.int64),
        np.where(protected, np.arange(len(mesh.vertices)) + 1, 0),
    ))
    _, inverse = np.unique(keys, axis=0, return_inverse=True)
    count = np.bincount(inverse)
    vertices = np.zeros((len(count), 3))
    np.add.at(vertices, inverse, mesh.vertices)
    vertices /= count[:, None]
    faces = inverse[mesh.faces]
    valid = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])
    triangle = vertices[faces]
    valid &= np.linalg.norm(np.cross(triangle[:, 1] - triangle[:, 0],
                                     triangle[:, 2] - triangle[:, 0]), axis=1) > 2e-10
    selected = np.flatnonzero(valid)
    _, unique = np.unique(np.sort(faces[selected], axis=1), axis=0, return_index=True)
    keep = selected[np.sort(unique)]
    candidate = Mesh(vertices, faces[keep], mesh.appearance.subset(keep) if mesh.appearance else None)
    candidate, compact = _compact(candidate)
    return candidate, compact[inverse]


def _simplify(mesh, target):
    if len(mesh.faces) <= target:
        return mesh, np.arange(len(mesh.vertices)), {
            "requestedTargetFaces": target, "targetReached": True, "attempts": 0,
            "method": "BOUNDED_VERTEX_CLUSTERING", "removedFaceCount": 0,
        }
    before = topology(mesh)
    if before["nonmanifold_edges"] or before["degenerate_faces"] or not before["consistent_winding"]:
        raise ValueError("PREPROCESS_SIMPLIFICATION_REQUIRES_VALID_TOPOLOGY")
    _, protected = _protected_vertices(mesh, include_uv=True)
    extent = float(np.linalg.norm(np.ptp(mesh.vertices, axis=0)))
    base = extent / max(np.sqrt(target), 2)
    best, mapping = mesh, np.arange(len(mesh.vertices))
    attempts = 0
    for factor in (.35, .6, 1, 1.6, 2.5, 4, 6, 10):
        attempts += 1
        candidate, candidate_mapping = _cluster(mesh, max(base * factor, 1e-8), protected)
        if len(candidate.faces) >= len(best.faces) and len(best.faces) > target:
            continue
        if not len(candidate.faces) or not _safe_topology(before, candidate):
            continue
        count, current = len(candidate.faces), len(best.faces)
        if ((current > target and count < current)
                or (count <= target and current <= target and count > current)):
            best, mapping = candidate, candidate_mapping
    return best, mapping, {
        "requestedTargetFaces": target, "targetReached": len(best.faces) <= target,
        "attempts": attempts, "method": "BOUNDED_VERTEX_CLUSTERING",
        "removedFaceCount": len(mesh.faces) - len(best.faces),
        "protectedVertexCount": int(np.count_nonzero(protected)),
        "restriction": "BOUNDARIES_MATERIAL_AND_UV_SEAMS_PINNED_TOPOLOGY_MUST_BE_PRESERVED",
    }


def preprocess(mesh, requested):
    params = validate_parameters(requested)
    original = mesh
    working = _copy(mesh)
    mapping = np.arange(len(mesh.vertices))
    before = {"topology": topology(mesh), "sampling": mesh_input_quality(mesh)}
    operations = []

    def compose(local_mapping):
        valid = mapping >= 0
        mapping[valid] = local_mapping[mapping[valid]]

    if params["keepLargestComponent"]:
        working, local, removed = _largest_component(working)
        compose(local)
        operations.append({"operation": "KEEP_LARGEST_COMPONENT_BY_FACE_COUNT",
                           "removedFaceCount": removed})
    if params["repairWinding"]:
        count = _repair_winding(working)
        operations.append({"operation": "REPAIR_CONSISTENT_WINDING", "flippedFaceCount": count,
                           "outwardOrientationVerified": False})
    if params.get("denoiseIterations", 0):
        operations.append(_denoise(working, params["denoiseIterations"],
                                  params.get("maxDisplacementMm", .2),
                                  params.get("featureAngleDegrees", 35)))
    if params["smoothingIterations"] and params["smoothingLambda"]:
        moved = _smooth(working, params["smoothingIterations"], params["smoothingLambda"])
        operations.append({"operation": "LAPLACIAN_SMOOTHING",
                           "iterations": params["smoothingIterations"],
                           "lambda": params["smoothingLambda"], "eligibleVertexCount": moved,
                           "boundaryAndMaterialVerticesPreserved": True})
    if params.get("targetFaces") is not None:
        working, local, details = _simplify(working, params["targetFaces"])
        compose(local)
        operations.append({"operation": "SIMPLIFY_MESH", **details})
    rotation = params.get("rotationDegrees", [0, 0, 0])
    if any(rotation):
        x, y, z = np.radians(rotation)
        rx = np.array([[1, 0, 0], [0, np.cos(x), -np.sin(x)], [0, np.sin(x), np.cos(x)]])
        ry = np.array([[np.cos(y), 0, np.sin(y)], [0, 1, 0], [-np.sin(y), 0, np.cos(y)]])
        rz = np.array([[np.cos(z), -np.sin(z), 0], [np.sin(z), np.cos(z), 0], [0, 0, 1]])
        matrix = rz @ ry @ rx
        working.vertices = working.vertices @ matrix.T
        operations.append({"operation": "EXPLICIT_AXIS_ROTATION", "rotationDegrees": rotation,
                           "order": "X_THEN_Y_THEN_Z", "pivot": "CANONICAL_ORIGIN_MM",
                           "rotationMatrix": matrix.tolist(), "automaticOrientationInferred": False})
    valid = mapping >= 0
    distances = np.linalg.norm(working.vertices[mapping[valid]] - original.vertices[valid], axis=1)
    after = {"topology": topology(working), "sampling": mesh_input_quality(working)}
    return working, {
        "requested": True, "parameters": params, "operations": operations,
        "applied": bool(operations), "before": before, "after": after,
        "geometryChanged": (not np.array_equal(original.vertices, working.vertices)
                            or not np.array_equal(original.faces, working.faces)),
        "removedFaceCount": len(original.faces) - len(working.faces),
        "removedVertexCount": len(original.vertices) - len(working.vertices),
        "unrepresentedInputVertexCount": int(np.count_nonzero(~valid)),
        "mergedVertexCount": max(0, int(np.count_nonzero(valid)) - len(working.vertices)),
        "maxRetainedVertexDisplacementMm": float(distances.max(initial=0)),
        "rmsRetainedVertexDisplacementMm": float(np.sqrt(np.mean(distances ** 2))) if len(distances) else 0,
        "measurementScope": "DERIVED_MESH_CHANGE_NOT_SCAN_ACCURACY",
        "scanAccuracyEvaluated": False, "noiseRemovalVerified": False,
        "sourceFileModified": False,
        "appearance": "FACE_UV_AND_MATERIAL_ASSOCIATION_RETAINED" if working.appearance else "GEOMETRY_ONLY",
    }

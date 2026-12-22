"""Exact full-resolution edge statistics with one uint64 per directed corner."""

import numpy as np

BLOCK = 65_536


def blocks(size):
    for start in range(0, size, BLOCK):
        yield slice(start, min(start + BLOCK, size))


def edge_keys(mesh):
    # Endpoints occupy 31 bits each. The low bit preserves direction for winding.
    encoded = np.empty((len(mesh.faces), 3), dtype=np.uint64)
    for sl in blocks(len(mesh.faces)):
        f = mesh.faces[sl]
        for i in range(3):
            a, b = f[:, i], f[:, (i + 1) % 3]
            encoded[sl, i] = (
                (np.minimum(a, b).astype(np.uint64) << 32)
                | (np.maximum(a, b).astype(np.uint64) << 1)
                | (a < b)
            )
    return encoded.reshape(-1)


def endpoints(keys):
    return (keys >> 32).astype("i4"), ((keys >> 1) & 0x7FFFFFFF).astype("i4")


def edge_groups(keys):
    keys.sort()
    starts = np.flatnonzero(np.r_[True, ((keys[1:] ^ keys[:-1]) >> 1) != 0]).astype("i4")
    counts = np.diff(starts, append=np.int32(keys.size)).astype("i4", copy=False)
    return starts, counts


def boundary_edges(mesh):
    original = edge_keys(mesh)
    ordered = original.copy()
    starts, counts = edge_groups(ordered)
    singles = ordered[starts[counts == 1]]
    # Preserve persisted loop IDs by reporting edges in original face/corner order.
    matches = np.empty(len(singles), dtype=np.uint64)
    offset = 0
    for sl in blocks(len(original)):
        batch = original[sl]
        subset = batch[np.isin(batch, singles, kind="sort")] if len(singles) else ()
        matches[offset : offset + len(subset)] = subset
        offset += len(subset)
    low, high = endpoints(matches)
    forward = (matches & 1) != 0
    return np.column_stack((np.where(forward, low, high), np.where(forward, high, low)))


def component_count(vertex_count, low, high):
    used = np.zeros(vertex_count, dtype=bool)
    used[low] = used[high] = True
    try:
        from scipy.sparse import csr_matrix
        from scipy.sparse.csgraph import connected_components
    except ImportError:
        # Parallel union of component roots and path compression. Only the
        # optional accelerated path needs scipy; numpy alone is sufficient.
        parent = np.arange(vertex_count, dtype="i4")
        while True:
            changed = False
            for sl in blocks(len(low)):
                a, b = parent[low[sl]], parent[high[sl]]
                if np.any(a != b):
                    np.minimum.at(parent, np.maximum(a, b), np.minimum(a, b))
                    changed = True
            while not np.array_equal(parent, parent[parent]):
                parent = parent[parent]
            if not changed:
                return int(np.count_nonzero(used & (parent == np.arange(vertex_count))))
    indptr = np.empty(vertex_count + 1, dtype="i4")
    indptr[0] = 0
    np.cumsum(np.bincount(low, minlength=vertex_count), out=indptr[1:])
    graph = csr_matrix(
        (np.ones(len(high), dtype=np.bool_), high, indptr), shape=(vertex_count, vertex_count)
    )
    return connected_components(graph, directed=False, return_labels=False) - int((~used).sum())


def topology_stats(mesh):
    keys = edge_keys(mesh)
    starts, counts = edge_groups(keys)
    pairs = starts[counts == 2]
    inconsistent = int(np.count_nonzero(keys[pairs] == keys[pairs + 1]))
    low, high = endpoints(keys[starts])
    # Keys sort in row/column order, so construct CSR directly without a COO copy.
    components = component_count(len(mesh.vertices), low, high)
    volume = 0.0
    degenerate = 0
    for sl in blocks(len(mesh.faces)):
        a, b, c = mesh.vertices[mesh.faces[sl]].transpose(1, 0, 2)
        volume += np.einsum("ij,ij->", a, np.cross(b, c)) / 6
        degenerate += np.count_nonzero(np.linalg.norm(np.cross(b - a, c - a), axis=1) * 0.5 < 1e-10)
    return {
        "vertices": len(mesh.vertices),
        "faces": len(mesh.faces),
        "boundary_edges": int((counts == 1).sum()),
        "nonmanifold_edges": int((counts > 2).sum()),
        "watertight": bool(np.all(counts == 2)),
        "consistent_winding": not inconsistent,
        "inconsistent_winding_edges": inconsistent,
        "degenerate_faces": int(degenerate),
        "components": int(components),
        "signed_volume_mm3": float(volume),
    }


def face_duplicates(faces):
    # A sorted triangle plus the parity of its permutation identifies one cyclic winding.
    # Repeated corners have only one cyclic orientation.
    rows = np.empty(len(faces), dtype=[("a", "u4"), ("b", "u4"), ("c", "u4")])
    for sl in blocks(len(faces)):
        tri = faces[sl]
        a, b, c = tri.T
        reverse = (a > b) ^ (a > c) ^ (b > c)
        packed = np.sort(tri, axis=1).astype("u4")
        for i, name in enumerate(("a", "b", "c")):
            rows[name][sl] = packed[:, i]
        rows["c"][sl] = (packed[:, 2] << 1) | (reverse & (a != b) & (a != c) & (b != c))
    rows.sort(order=["a", "b", "c"])
    oriented_duplicates = int(np.count_nonzero(rows[1:] == rows[:-1]))
    rows["c"] >>= 1
    duplicates = int(np.count_nonzero(rows[1:] == rows[:-1]))
    return duplicates, oriented_duplicates, duplicates - oriented_duplicates


def quality_stats(mesh):
    from .quality import distribution

    keys = edge_keys(mesh)
    keys >>= 1
    keys.sort()
    unique = keys[np.r_[True, keys[:-1] != keys[1:]]]
    del keys
    lengths = np.empty(len(unique))
    used = np.zeros(len(mesh.vertices), dtype=bool)
    for sl in blocks(len(unique)):
        lo, hi = endpoints(unique[sl] << 1)
        used[lo] = used[hi] = True
        lengths[sl] = np.linalg.norm(mesh.vertices[lo] - mesh.vertices[hi], axis=1)
    dupe, same, opposed = face_duplicates(mesh.faces)
    return {
        "referencedVertexCount": int(used.sum()),
        "unusedVertexCount": int((~used).sum()),
        "duplicateFaceCount": dupe,
        "sameWindingDuplicateFaceCount": same,
        "opposedWindingDuplicateFaceGroupCount": opposed,
        "uniqueEdgeCount": len(unique),
        "edgeLengthMm": distribution(lengths),
        "triangleAreaMm2": distribution(mesh.triangle_areas()),
        "measurementScope": "INPUT_MESH_STRUCTURE_AND_SAMPLING",
        "scanAccuracyEvaluated": False,
        "scanNoiseEvaluated": False,
    }

"""Triangle mesh utilities adapted from the project's verified geometry experiment.

Canonical coordinates are millimetres, Y-up. GLB converts millimetres to metres.
Original experimental inputs and outputs are never read by runtime code.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import json
import struct
import numpy as np
from .appearance import Appearance


@dataclass
class Mesh:
    vertices: np.ndarray
    faces: np.ndarray
    appearance: Appearance | None = None

    def write_obj(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("w") as f:
            f.write("# REFORM canonical mesh; millimetres; Y-up\n")
            for v in self.vertices:
                f.write("v %.12f %.12f %.12f\n" % tuple(v))
            for face in self.faces:
                f.write("f %d %d %d\n" % tuple(face + 1))

    @classmethod
    def read_obj(cls, path: Path):
        vertices, faces = [], []
        for line in path.read_text().splitlines():
            p = line.split()
            if not p:
                continue
            if p[0] == "v":
                vertices.append([float(x) for x in p[1:4]])
            elif p[0] == "f":
                if len(p) != 4:
                    raise ValueError("This verification adapter requires triangular OBJ.")
                faces.append([int(x.split("/")[0]) - 1 for x in p[1:]])
        return cls(np.asarray(vertices, dtype=float), np.asarray(faces, dtype=np.int64))

    def subset(self, face_mask):
        faces = self.faces[face_mask]
        used, inverse = np.unique(faces, return_inverse=True)
        return Mesh(self.vertices[used].copy(), inverse.reshape(-1, 3),
                    self.appearance.subset(face_mask) if self.appearance else None)

    def triangle_areas(self):
        from .dense_geometry import blocks
        areas = np.empty(len(self.faces))
        for sl in blocks(len(self.faces)):
            a, b, c = self.vertices[self.faces[sl]].transpose(1, 0, 2)
            areas[sl] = np.linalg.norm(np.cross(b-a, c-a), axis=1) / 2
        return areas

    def write_glb(self, path: Path, patch_face_start: int | None = None, *, geometry_only=False):
        if self.appearance is not None:
            from .appearance_export import write_textured_glb
            write_textured_glb(self, path, patch_face_start)
            return
        # glTF 2.0 binary, a real mesh rather than a rendered image.
        vertices = (self.vertices * .001).astype("<f4")
        normals = np.zeros_like(self.vertices)
        from .dense_geometry import blocks
        for sl in blocks(len(self.faces)):
            faces = self.faces[sl]
            a, b, c = self.vertices[faces].transpose(1, 0, 2)
            fn = np.cross(b-a, c-a)
            for i in range(3):
                np.add.at(normals, faces[:, i], fn)
        normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-30)
        normals = normals.astype("<f4")
        blob = bytearray()
        views, accessors = [], []

        def add(array, component, kind, target, bounds=False):
            while len(blob) % 4:
                blob.append(0)
            offset = len(blob)
            payload = array.tobytes()
            blob.extend(payload)
            view = len(views)
            views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(payload), "target": target})
            accessor = {"bufferView": view, "componentType": component, "count": len(array), "type": kind}
            if bounds:
                accessor["min"] = array.min(axis=0).tolist()
                accessor["max"] = array.max(axis=0).tolist()
            accessors.append(accessor)
            return len(accessors) - 1

        pos = add(vertices, 5126, "VEC3", 34962, True)
        normal = add(normals, 5126, "VEC3", 34962)
        materials = [
            {"name": "observed", "pbrMetallicRoughness": {"baseColorFactor": [.69, .76, .79, 1], "metallicFactor": 0, "roughnessFactor": .65}, "doubleSided": True},
            {"name": "algorithm_patch", "pbrMetallicRoughness": {"baseColorFactor": [.95, .57, .15, 1], "metallicFactor": 0, "roughnessFactor": .6}, "doubleSided": True},
        ]
        primitives = []
        ranges = [(0, len(self.faces), 0)] if patch_face_start is None else [
            (0, patch_face_start, 0), (patch_face_start, len(self.faces), 1),
        ]
        for start, end, material in ranges:
            if end <= start:
                continue
            index = add(self.faces[start:end].astype("<u4").reshape(-1), 5125, "SCALAR", 34963)
            primitive = {"attributes": {"POSITION": pos, "NORMAL": normal}, "indices": index}
            if not geometry_only:
                primitive["material"] = material
            primitives.append(primitive)
        document = {
            "asset": {"version": "2.0", "generator": "REFORM CPU geometry worker v1"},
            "scene": 0, "scenes": [{"nodes": [0]}],
            "nodes": [{"mesh": 0}],
            "meshes": [{"primitives": primitives}],
            "buffers": [{"byteLength": len(blob)}], "bufferViews": views, "accessors": accessors,
            "extras": {"units": "metres", "sourceUnits": "millimetres", "sourceUpAxis": "Y"},
        }
        if not geometry_only:
            document["materials"] = materials
        js = json.dumps(document, separators=(",", ":")).encode()
        js += b" " * ((-len(js)) % 4)
        blob.extend(b"\x00" * ((-len(blob)) % 4))
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("wb") as stream:
            stream.write(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(blob)))
            stream.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
            stream.write(struct.pack("<II", len(blob), 0x004E4942))
            stream.write(blob)


def oriented_boundary_edges(mesh: Mesh):
    if len(mesh.faces) > 200_000:
        from .dense_geometry import boundary_edges
        return boundary_edges(mesh)
    directed = mesh.faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2)
    _, inverse, counts = np.unique(np.sort(directed, axis=1), axis=0, return_inverse=True, return_counts=True)
    return directed[counts[inverse] == 1]


def boundary_loops(mesh: Mesh):
    edges = oriented_boundary_edges(mesh)
    outgoing = {}
    for a, b in edges:
        if int(a) in outgoing:
            raise ValueError("Branched or inconsistently wound boundary requires manual review.")
        outgoing[int(a)] = int(b)
    loops = []
    # Keep the original insertion order (and therefore persisted B001… IDs).
    # Restarting a dict iterator after every loop scans all previously deleted
    # slots again, making disconnected-triangle inputs quadratic. Snapshot the
    # keys once and skip vertices already consumed by an earlier loop.
    for start in tuple(outgoing):
        if start not in outgoing:
            continue
        loop, current = [], start
        while True:
            loop.append(current)
            if current not in outgoing:
                raise ValueError("Open boundary chain; automatic repair refused.")
            current = outgoing.pop(current)
            if current == start:
                break
            if len(loop) > len(edges):
                raise ValueError("Invalid boundary.")
        loops.append(np.asarray(loop, dtype=np.int64))
    return loops


def topology(mesh: Mesh):
    if len(mesh.faces) > 200_000:
        from .dense_geometry import topology_stats
        return topology_stats(mesh)
    directed = mesh.faces[:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2)
    edges, inverse, counts = np.unique(np.sort(directed, axis=1), axis=0, return_inverse=True, return_counts=True)
    signs = np.where(directed[:, 0] < directed[:, 1], 1, -1)
    winding_sum = np.zeros(len(edges), dtype=int)
    np.add.at(winding_sum, inverse, signs)
    parent = np.arange(len(mesh.vertices))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b in edges:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb
    components = len({find(int(i)) for i in np.unique(mesh.faces)})
    tri = mesh.vertices[mesh.faces]
    volume = float(np.einsum("ij,ij->i", tri[:, 0], np.cross(tri[:, 1], tri[:, 2])).sum() / 6)
    return {
        "vertices": len(mesh.vertices), "faces": len(mesh.faces),
        "boundary_edges": int(np.sum(counts == 1)),
        "nonmanifold_edges": int(np.sum(counts > 2)),
        "watertight": bool(np.all(counts == 2)),
        "consistent_winding": bool(np.all(winding_sum[counts == 2] == 0)),
        "inconsistent_winding_edges": int(np.count_nonzero(winding_sum[counts == 2])),
        "degenerate_faces": int(np.sum(mesh.triangle_areas() < 1e-10)),
        "components": components, "signed_volume_mm3": volume,
    }


def sample_surface(mesh: Mesh, count: int, rng):
    areas = mesh.triangle_areas()
    faces = rng.choice(len(mesh.faces), size=count, p=areas / areas.sum())
    t = mesh.vertices[mesh.faces[faces]]
    u = np.sqrt(rng.random(count))
    v = rng.random(count)
    return ((1 - u)[:, None] * t[:, 0] + (u * (1 - v))[:, None] * t[:, 1] + (u * v)[:, None] * t[:, 2])


def point_mesh_distances(points: np.ndarray, mesh: Mesh):
    """Exact point-to-triangle minima for sampled points, with bounded memory."""
    triangles = mesh.vertices[mesh.faces]
    output = np.full(len(points), np.inf)
    for begin in range(0, len(points), 80):
        p = points[begin:begin + 80, None, :]
        best = np.full(len(p), np.inf)
        for start in range(0, len(triangles), 512):
            tri = triangles[start:start + 512]
            a, b, c = tri[:, 0], tri[:, 1], tri[:, 2]
            ab, ac = b - a, c - a
            ap = p - a[None]
            aa = np.einsum("ij,ij->i", ab, ab)
            bb = np.einsum("ij,ij->i", ab, ac)
            cc = np.einsum("ij,ij->i", ac, ac)
            d = np.einsum("pfi,fi->pf", ap, ab)
            e = np.einsum("pfi,fi->pf", ap, ac)
            denominator = aa * cc - bb * bb
            safe = np.maximum(denominator, 1e-30)
            u = (cc[None] * d - bb[None] * e) / safe[None]
            v = (aa[None] * e - bb[None] * d) / safe[None]
            inside = (u >= 0) & (v >= 0) & (u + v <= 1) & (denominator[None] > 1e-24)
            normal = np.cross(ab, ac)
            plane_distance = np.einsum("pfi,fi->pf", ap, normal) ** 2 / np.maximum(np.einsum("fi,fi->f", normal, normal)[None], 1e-30)
            distance = np.where(inside, plane_distance, np.inf)
            for x, y in [(a, b), (b, c), (c, a)]:
                edge = y - x
                offset = p - x[None]
                t = np.clip(np.einsum("pfi,fi->pf", offset, edge) / np.maximum(np.einsum("fi,fi->f", edge, edge)[None], 1e-30), 0, 1)
                residual = offset - t[..., None] * edge[None]
                distance = np.minimum(distance, np.einsum("pfi,pfi->pf", residual, residual))
            best = np.minimum(best, distance.min(axis=1))
        output[begin:begin + len(p)] = np.sqrt(np.maximum(best, 0))
    return output

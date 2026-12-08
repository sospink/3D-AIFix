"""Small static single-material glTF writer; units in source arrays are mm."""
from pathlib import Path
import json
import struct
import numpy as np


def write_glb(path: Path, vertices, faces, texture: Path, material: dict, uv_mode: str):
    triangles = vertices[faces]
    normals = np.zeros_like(vertices)
    face_normals = np.cross(triangles[:, 1] - triangles[:, 0],
                            triangles[:, 2] - triangles[:, 0])
    for corner in range(3):
        np.add.at(normals, faces[:, corner], face_normals)
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-20)
    if uv_mode == "cylinder":
        u = np.mod(np.arctan2(triangles[..., 2], triangles[..., 0]), 2 * np.pi) / (2 * np.pi)
        # Repeat-wrap seam duplicated in UV space only; geometry is welded on ingestion.
        seam = np.ptp(u, axis=1) > .5
        u[seam] += (u[seam] < .5)
        height = triangles[..., 1] / 120
        radial = triangles.mean(axis=1).copy()
        radial[:, 1] = 0
        inward = np.einsum("ij,ij->i", face_normals, radial) < 0
        v = .20 + height * .78
        v[inward] = .015 + height[inward] * .13
    else:
        lower, upper = vertices.min(axis=0), vertices.max(axis=0)
        u = (triangles[..., 0] - lower[0]) / (upper[0] - lower[0])
        v = (triangles[..., 2] - lower[2]) / (upper[2] - lower[2])
        if uv_mode == "tray":
            underside = face_normals[:, 1] < -.5 * np.linalg.norm(face_normals, axis=1)
            v = .02 + v * .72
            v[underside] = .80 + (v[underside] - .02) / .72 * .18
    uv = np.stack([u, v], axis=-1).reshape(-1, 2).astype("<f4")
    flat_vertices = (triangles.reshape(-1, 3) / 1000).astype("<f4")
    flat_normals = normals[faces].reshape(-1, 3).astype("<f4")
    indices = np.arange(len(flat_vertices), dtype="<u4")
    blob, views, accessors = bytearray(), [], []

    def view(data, target=None):
        blob.extend(b"\0" * ((-len(blob)) % 4))
        item = {"buffer": 0, "byteOffset": len(blob), "byteLength": len(data)}
        if target is not None:
            item["target"] = target
        views.append(item)
        blob.extend(data)
        return len(views) - 1

    def accessor(array, component_type, kind, target, bounds=False):
        item = {"bufferView": view(array.tobytes(), target), "componentType": component_type,
                "count": len(array), "type": kind}
        if bounds:
            item.update(min=array.min(axis=0).tolist(), max=array.max(axis=0).tolist())
        accessors.append(item)
        return len(accessors) - 1

    pos = accessor(flat_vertices, 5126, "VEC3", 34962, True)
    normal = accessor(flat_normals, 5126, "VEC3", 34962)
    texcoord = accessor(uv, 5126, "VEC2", 34962)
    index = accessor(indices, 5125, "SCALAR", 34963)
    image = view(texture.read_bytes())
    document = {
        "asset": {"version": "2.0", "generator": "RE:FORM Desktop Collection / procedural design"},
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
        "meshes": [{"name": material["name"], "primitives": [{
            "attributes": {"POSITION": pos, "NORMAL": normal, "TEXCOORD_0": texcoord},
            "indices": index, "material": 0,
        }]}],
        "materials": [{"name": material["name"], "pbrMetallicRoughness": {
            "baseColorTexture": {"index": 0}, "baseColorFactor": [1, 1, 1, 1],
            "metallicFactor": 0, "roughnessFactor": material["roughness"],
        }, "doubleSided": True}],
        "textures": [{"source": 0, "sampler": 0}],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
        "images": [{"bufferView": image, "mimeType": "image/png"}],
        "buffers": [{"byteLength": len(blob)}], "bufferViews": views, "accessors": accessors,
        "extras": {"origin": "PROCEDURAL_DESIGN", "units": "metres", "upAxis": "Y",
                   "notAScannedObject": True},
    }
    encoded = json.dumps(document, ensure_ascii=False, separators=(",", ":")).encode()
    encoded += b" " * ((-len(encoded)) % 4)
    blob.extend(b"\0" * ((-len(blob)) % 4))
    total = 12 + 8 + len(encoded) + 8 + len(blob)
    output = struct.pack("<III", 0x46546c67, 2, total)
    output += struct.pack("<II", len(encoded), 0x4e4f534a) + encoded
    output += struct.pack("<II", len(blob), 0x004e4942) + blob
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(output)

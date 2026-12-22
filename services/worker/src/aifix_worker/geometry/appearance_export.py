"""Self-contained GLB material export; geometry calculations keep welded vertices."""
import json
import struct

import numpy as np


def _vertex_normals(mesh):
    # Keep the original accumulation order, but bound the temporary triangle arrays.
    normals = np.zeros_like(mesh.vertices)
    face_normals = np.empty((len(mesh.faces), 3), dtype=mesh.vertices.dtype)
    for start in range(0, len(mesh.faces), 65536):
        block = slice(start, start + 65536)
        triangles = mesh.vertices[mesh.faces[block]]
        face_normals[block] = np.cross(
            triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0]
        )
    for corner in range(3):
        np.add.at(normals, mesh.faces[:, corner], face_normals)
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-30)
    return normals.astype("<f4", copy=False)


def write_textured_glb(mesh, path, patch_face_start=None):
    appearance = mesh.appearance
    positions = (mesh.vertices * .001).astype("<f4")
    normals = _vertex_normals(mesh)
    uv = appearance.face_uv.reshape(-1, 2).astype("<f4")
    if len(uv) != mesh.faces.size or not np.all(np.isfinite(uv)):
        raise ValueError("INVALID_TEXTURED_EXPORT_UV")
    binary, views, accessors = bytearray(), [], []

    def add_bytes(payload, target=None):
        binary.extend(b"\x00" * (-len(binary) % 4))
        view = {"buffer": 0, "byteOffset": len(binary), "byteLength": len(payload)}
        if target:
            view["target"] = target
        views.append(view)
        binary.extend(payload)
        return len(views) - 1

    def attribute(array, kind, bounds=False):
        view = add_bytes(array.tobytes(), 34962)
        accessor = {"bufferView": view, "componentType": 5126, "count": len(array), "type": kind}
        if bounds:
            accessor.update(min=array.min(axis=0).tolist(), max=array.max(axis=0).tolist())
        accessors.append(accessor)
        return len(accessors) - 1

    material_ids = appearance.material_ids
    slots = appearance.material_slots
    if (len(material_ids) != len(mesh.faces) or np.any(material_ids < 0)
            or np.any(material_ids >= len(slots))):
        raise ValueError("INVALID_EXPORT_FACE_MATERIAL")
    starts = np.r_[0, np.flatnonzero(np.diff(material_ids)) + 1]
    ends = np.r_[starts[1:], len(material_ids)]
    if len(starts) > 4096:
        raise ValueError("MATERIAL_RUN_COMPLEXITY_LIMIT")
    primitives = []
    # Contiguous material runs preserve face order and therefore stable boundary
    # identities. Globally grouping by material would reorder archived geometry.
    for start, end in zip(starts, ends):
        selection = slice(start * 3, end * 3)
        # Attribute seams require distinct render vertices, but ordinary shared
        # corners do not. Preserve face order using an explicit index accessor,
        # rather than expanding a large scan to three vertices per triangle.
        keys = np.empty((end-start)*3, dtype=[("vertex", "<i8"), ("u", "<f4"), ("v", "<f4")])
        keys["vertex"] = mesh.faces[start:end].reshape(-1)
        keys["u"], keys["v"] = uv[selection].T
        unique, first, inverse = np.unique(keys, return_index=True, return_inverse=True)
        del keys
        vertex_ids = unique["vertex"]
        attributes = {"POSITION": attribute(positions[vertex_ids], "VEC3", True),
                      "NORMAL": attribute(normals[vertex_ids], "VEC3"),
                      "TEXCOORD_0": attribute(uv[selection][first], "VEC2")}
        index_view = add_bytes(inverse.astype("<u4").tobytes(), 34963)
        accessors.append({"bufferView": index_view, "componentType": 5125,
                          "count": len(inverse), "type": "SCALAR"})
        primitives.append({"attributes": attributes, "indices": len(accessors)-1,
                           "material": int(material_ids[start]), "mode": 4})
        del unique, first, inverse, vertex_ids
    materials, images, textures, samplers = [], [], [], []
    image_lookup = {}
    for index, slot in enumerate(slots):
        pbr = dict(slot.material)
        if slot.image:
            if slot.image not in image_lookup:
                image_lookup[slot.image] = len(images)
                images.append({"bufferView": add_bytes(slot.image), "mimeType": slot.mime_type})
            image_index = image_lookup[slot.image]
            samplers.append(slot.sampler)
            textures.append({"source": image_index, "sampler": len(samplers) - 1})
            pbr["baseColorTexture"] = {"index": len(textures) - 1}
        materials.append({"name": f"observed_{index}", "pbrMetallicRoughness": pbr, "doubleSided": True})
    document = {
        "asset": {"version": "2.0", "generator": "REFORM bounded textured geometry worker"},
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": primitives}], "materials": materials,
        "images": images, "textures": textures, "samplers": samplers,
        "buffers": [{"byteLength": len(binary)}], "bufferViews": views, "accessors": accessors,
        "extras": {"units": "metres", "sourceUnits": "millimetres", "sourceUpAxis": "Y",
                   "appearance": appearance.summary(),
                   "patchFaceStart": patch_face_start,
                   "patchAppearance": "INFERRED_NOT_CAPTURED" if patch_face_start is not None else None},
    }
    encoded = json.dumps(document, separators=(",", ":")).encode()
    encoded += b" " * (-len(encoded) % 4)
    binary.extend(b"\x00" * (-len(binary) % 4))
    data = struct.pack("<III", 0x46546C67, 2, 28 + len(encoded) + len(binary))
    data += struct.pack("<II", len(encoded), 0x4E4F534A) + encoded
    data += struct.pack("<II", len(binary), 0x004E4942) + binary
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)

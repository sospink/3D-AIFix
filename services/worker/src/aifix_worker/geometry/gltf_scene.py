"""Expand one static active glTF scene while retaining face material and UV seams."""
import numpy as np

from .appearance import (
    MaterialSlot, MAX_MATERIALS, MAX_TOTAL_IMAGE_BYTES,
    _accessor, _index, appearance_from_slots, glb_document, validate_image,
)

MAX_INSTANCES = 256
MAX_PRIMITIVES = 4096


def _vector(value, length, code):
    result = np.asarray(value, dtype=float)
    if result.shape != (length,) or not np.all(np.isfinite(result)):
        raise ValueError(code)
    return result


def node_matrix(node):
    if "matrix" in node:
        if any(key in node for key in ("translation", "rotation", "scale")):
            raise ValueError("GLB_MATRIX_AND_TRS_CONFLICT")
        matrix = _vector(node["matrix"], 16, "INVALID_GLB_TRANSFORM").reshape(4, 4, order="F")
        if not np.allclose(matrix[3], [0, 0, 0, 1], atol=1e-10):
            raise ValueError("GLB_NON_AFFINE_TRANSFORM")
    else:
        translation = _vector(node.get("translation", [0, 0, 0]), 3, "INVALID_GLB_TRANSFORM")
        scale = _vector(node.get("scale", [1, 1, 1]), 3, "INVALID_GLB_TRANSFORM")
        x, y, z, w = _vector(node.get("rotation", [0, 0, 0, 1]), 4, "INVALID_GLB_TRANSFORM")
        if abs(x*x + y*y + z*z + w*w - 1) > 1e-5:
            raise ValueError("INVALID_GLB_ROTATION")
        rotation = np.array([
            [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
            [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
            [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)],
        ])
        matrix = np.eye(4)
        matrix[:3, :3] = rotation @ np.diag(scale)
        matrix[:3, 3] = translation
    if abs(np.linalg.det(matrix[:3, :3])) < 1e-18:
        raise ValueError("GLB_SINGULAR_TRANSFORM")
    return matrix


def _instances(document):
    nodes = document.get("nodes", [])
    scenes = document.get("scenes", [])
    if scenes:
        roots = _index(scenes, document.get("scene", 0), "INVALID_GLB_SCENE").get("nodes", [])
    else:
        children = {child for node in nodes for child in node.get("children", [])}
        roots = [i for i in range(len(nodes)) if i not in children]
    queue = [(index, np.eye(4)) for index in reversed(roots)]
    visited, instances = set(), []
    while queue:
        index, parent = queue.pop()
        if index in visited:
            raise ValueError("INVALID_GLB_ACTIVE_SCENE_TREE")
        visited.add(index)
        node = _index(nodes, index, "INVALID_GLB_SCENE_NODE")
        if node.get("extensions"):
            raise ValueError("GLB_NODE_EXTENSION_UNSUPPORTED")
        world = parent @ node_matrix(node)
        if not np.all(np.isfinite(world)):
            raise ValueError("INVALID_GLB_TRANSFORM")
        if "mesh" in node:
            instances.append((node["mesh"], world))
        if len(instances) > MAX_INSTANCES:
            raise ValueError("GLB_INSTANCE_LIMIT")
        queue.extend((child, world) for child in reversed(node.get("children", [])))
    return instances


def _image(document, binary, image_index):
    image = _index(document.get("images", []), image_index, "INVALID_GLB_TEXTURE_IMAGE")
    if "uri" in image:
        raise ValueError("TEXTURED_GLB_EMBEDDED_BUFFER_REQUIRED")
    view = _index(document.get("bufferViews", []), image.get("bufferView"),
                  "INVALID_GLB_TEXTURE_IMAGE")
    start, size = view.get("byteOffset", 0), view.get("byteLength", 0)
    if view.get("buffer", 0) != 0 or start < 0 or size < 0 or start + size > len(binary):
        raise ValueError("INVALID_GLB_TEXTURE_IMAGE")
    payload = binary[start:start + size]
    validate_image(payload, image.get("mimeType"))
    return payload, image["mimeType"]


def _slots(document, binary):
    materials = document.get("materials", [])
    if len(materials) > MAX_MATERIALS or len(document.get("images", [])) > MAX_MATERIALS:
        raise ValueError("MATERIAL_COUNT_LIMIT")
    decoded_images, total = {}, 0
    slots = []
    for material in materials:
        if material.get("extensions") or any(material.get(key) for key in (
                "normalTexture", "occlusionTexture", "emissiveTexture")):
            raise ValueError("TEXTURED_GLB_MATERIAL_FEATURE_UNSUPPORTED")
        pbr = material.get("pbrMetallicRoughness", {})
        if pbr.get("metallicRoughnessTexture") or material.get("alphaMode", "OPAQUE") != "OPAQUE":
            raise ValueError("TEXTURED_GLB_MATERIAL_FEATURE_UNSUPPORTED")
        factor = _vector(pbr.get("baseColorFactor", [1, 1, 1, 1]), 4,
                         "INVALID_TEXTURED_GLB_MATERIAL")
        roughness, metallic = pbr.get("roughnessFactor", 1), pbr.get("metallicFactor", 1)
        if np.any((factor < 0) | (factor > 1)) or not all(
                type(value) in (float, int) and np.isfinite(value) and 0 <= value <= 1
                for value in (roughness, metallic)):
            raise ValueError("INVALID_TEXTURED_GLB_MATERIAL")
        info = pbr.get("baseColorTexture")
        image_bytes = mime_type = None
        sampler = {}
        if info is not None:
            if info.get("texCoord", 0) != 0 or info.get("extensions"):
                raise ValueError("TEXTURED_GLB_MATERIAL_FEATURE_UNSUPPORTED")
            texture = _index(document.get("textures", []), info.get("index"), "INVALID_GLB_TEXTURE")
            if texture.get("extensions"):
                raise ValueError("TEXTURED_GLB_MATERIAL_FEATURE_UNSUPPORTED")
            index = texture.get("source")
            if index not in decoded_images:
                decoded_images[index] = _image(document, binary, index)
                total += len(decoded_images[index][0])
                if total > MAX_TOTAL_IMAGE_BYTES:
                    raise ValueError("TEXTURE_TOTAL_BYTES_LIMIT")
            image_bytes, mime_type = decoded_images[index]
            if "sampler" in texture:
                sampler = _index(document.get("samplers", []), texture["sampler"], "INVALID_GLB_SAMPLER")
            for key, allowed in (("wrapS", (33071, 33648, 10497)), ("wrapT", (33071, 33648, 10497)),
                                 ("magFilter", (9728, 9729)),
                                 ("minFilter", (9728, 9729, 9984, 9985, 9986, 9987))):
                if key in sampler and sampler[key] not in allowed:
                    raise ValueError("INVALID_GLB_SAMPLER")
        slots.append(MaterialSlot(image_bytes, mime_type, {
            "baseColorFactor": factor.tolist(), "roughnessFactor": float(roughness),
            "metallicFactor": float(metallic),
        }, {key: value for key, value in sampler.items()
            if key in ("wrapS", "wrapT", "magFilter", "minFilter")}))
    return slots


def load_glb_appearance(raw, *, geometry_supported=False):
    from ..model_limits import MAX_DENSE_VERTICES, MAX_CANDIDATE_FACES
    document, binary = glb_document(raw)
    geometry_only = not document.get("materials") and not document.get("images")
    if geometry_only and not geometry_supported:
        return None
    slots = _slots(document, binary)
    instances = _instances(document)
    vertices, faces, uv, material_ids = [], [], [], []
    vertex_total = face_total = primitive_total = 0
    for mesh_index, world in instances:
        mesh = _index(document.get("meshes", []), mesh_index, "INVALID_GLB_MESH")
        # Primitives often share one large POSITION accessor while assigning
        # disjoint index ranges to different materials. Do not decode/count the
        # same instance's shared vertices repeatedly.
        position_cache, uv_cache = {}, {}
        for primitive in mesh.get("primitives", []):
            primitive_total += 1
            if primitive_total > MAX_PRIMITIVES:
                raise ValueError("GLB_PRIMITIVE_LIMIT")
            if primitive.get("extensions") or primitive.get("mode", 4) != 4:
                raise ValueError("TEXTURED_GLB_PRIMITIVE_UNSUPPORTED")
            material_id = primitive.get("material")
            if material_id is None:
                # A glTF primitive with no material uses glTF's default white material.
                default = MaterialSlot(None, None, {"baseColorFactor": [1, 1, 1, 1],
                                                    "metallicFactor": 1, "roughnessFactor": 1}, {})
                if default not in slots:
                    if len(slots) >= MAX_MATERIALS:
                        raise ValueError("MATERIAL_COUNT_LIMIT")
                    slots.append(default)
                material_id = slots.index(default)
            slot = _index(slots, material_id, "INVALID_GLB_MATERIAL")
            attributes = primitive.get("attributes", {})
            position_id = attributes.get("POSITION")
            _index(document.get("accessors", []), position_id, "INVALID_TEXTURED_GLB_ACCESSOR")
            if position_id not in position_cache:
                positions = _accessor(document, binary, position_id, "VEC3", 3)
                offset = vertex_total
                vertex_total += len(positions)
                if vertex_total > MAX_DENSE_VERTICES:
                    raise ValueError("MODEL_COMPLEXITY_LIMIT")
                transformed = np.asarray(positions, dtype=float) @ world[:3, :3].T + world[:3, 3]
                vertices.append(transformed)
                position_cache[position_id] = (positions, offset)
            positions, offset = position_cache[position_id]
            if geometry_only:
                texcoords = None
            elif "TEXCOORD_0" in attributes:
                uv_id = attributes["TEXCOORD_0"]
                _index(document.get("accessors", []), uv_id, "INVALID_TEXTURED_GLB_ACCESSOR")
                if uv_id not in uv_cache:
                    uv_cache[uv_id] = _accessor(document, binary, uv_id, "VEC2", 2)
                texcoords = uv_cache[uv_id]
            else:
                texcoords = np.zeros((len(positions), 2))
            if not geometry_only and ((slot.image and "TEXCOORD_0" not in attributes) or len(positions) != len(texcoords)):
                raise ValueError("INVALID_GLB_TEXCOORD")
            if texcoords is not None and np.any(np.abs(texcoords) > 1e6):
                raise ValueError("INVALID_GLB_TEXCOORD")
            indices = (_accessor(document, binary, primitive["indices"], "SCALAR", 1, integer=True)
                       .reshape(-1) if "indices" in primitive else np.arange(len(positions)))
            if len(indices) % 3 or indices.max(initial=0) >= len(positions):
                raise ValueError("INVALID_GLB_TRIANGLE_INDICES")
            face = indices.astype(np.int32).reshape(-1, 3)
            face_total += len(face)
            if face_total > MAX_CANDIDATE_FACES:
                raise ValueError("MODEL_COMPLEXITY_LIMIT")
            # A reflection reverses winding; applying the same permutation to UV
            # retains the appearance attached to each geometric corner.
            if np.linalg.det(world[:3, :3]) < 0:
                face = face[:, [0, 2, 1]]
            faces.append(face + offset)
            if not geometry_only:
                uv.append(texcoords[face])
                material_ids.append(np.full(len(face), material_id, dtype=np.int64))
    if not vertices:
        raise ValueError("EMPTY_MODEL")
    if geometry_only:
        return np.concatenate(vertices), np.concatenate(faces), None
    appearance = appearance_from_slots(np.concatenate(uv), np.concatenate(material_ids), slots, {
        "nodeTransformsApplied": True, "meshInstanceCount": len(instances),
        "materialCount": len(slots), "activeSceneOnly": True,
    })
    return np.concatenate(vertices), np.concatenate(faces), appearance

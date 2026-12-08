"""Bounded base-colour GLB ingestion, independent of geometric vertex welding."""
from __future__ import annotations

from dataclasses import dataclass
import hashlib
import io
import json
import struct
import warnings

import numpy as np
from PIL import Image

MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_IMAGE_EDGE = 4096
MAX_IMAGE_PIXELS = 16_777_216
MAX_MATERIALS = 32
MAX_TOTAL_IMAGE_BYTES = 32 * 1024 * 1024


@dataclass(frozen=True)
class MaterialSlot:
    image: bytes | None
    mime_type: str | None
    material: dict
    sampler: dict


@dataclass
class Appearance:
    # Per-corner UV preserves atlas seams when equal positions are welded.
    face_uv: np.ndarray
    image: bytes | None
    mime_type: str | None
    material: dict
    sampler: dict
    face_material: np.ndarray | None = None
    extra_materials: tuple[MaterialSlot, ...] = ()
    source_metadata: dict | None = None

    @property
    def material_slots(self):
        return (MaterialSlot(self.image, self.mime_type, self.material, self.sampler),
                *self.extra_materials)

    @property
    def material_ids(self):
        return (self.face_material if self.face_material is not None
                else np.zeros(len(self.face_uv), dtype=np.int64))

    @property
    def has_textures(self):
        return any(slot.image for slot in self.material_slots)

    def with_faces(self, uv, material_ids):
        return Appearance(uv, self.image, self.mime_type, self.material, self.sampler,
                          material_ids, self.extra_materials, self.source_metadata)

    def subset(self, mask):
        return self.with_faces(self.face_uv[mask].copy(), self.material_ids[mask].copy())

    def summary(self):
        hashes = list(dict.fromkeys(hashlib.sha256(slot.image).hexdigest()
                                    for slot in self.material_slots if slot.image))
        return {"mode": "EMBEDDED_BASE_COLOR" if hashes else "PBR_BASE_COLOR",
                "textureSha256": hashes[0] if hashes else None, "textureSha256List": hashes,
                "mimeType": self.mime_type, "uvCoordinates": "PER_FACE_CORNER",
                "materialCount": len(self.material_slots), "textureCount": len(hashes),
                "observedTexturePreserved": bool(hashes), "observedMaterialPreserved": True}


def appearance_from_slots(uv, material_ids, slots, metadata=None):
    if not slots or len(slots) > MAX_MATERIALS:
        raise ValueError("MATERIAL_COUNT_LIMIT")
    first = slots[0]
    return Appearance(uv, first.image, first.mime_type, first.material, first.sampler,
                      material_ids, tuple(slots[1:]), metadata)


def glb_document(raw):
    length, kind = struct.unpack_from("<II", raw, 12)
    if kind != 0x4E4F534A:
        raise ValueError("INVALID_GLB_JSON")
    document = json.loads(raw[20:20 + length])
    offset = 20 + length
    if offset + 8 > len(raw):
        return document, b""
    size, kind = struct.unpack_from("<II", raw, offset)
    if kind != 0x004E4942 or size > len(raw) - offset - 8:
        raise ValueError("INVALID_GLB_BINARY")
    return document, raw[offset + 8:offset + 8 + size]


def validate_image(image, mime_type):
    if mime_type not in ("image/png", "image/jpeg"):
        raise ValueError("TEXTURE_FORMAT_UNSUPPORTED")
    if not image or len(image) > MAX_IMAGE_BYTES:
        raise ValueError("TEXTURE_BYTES_LIMIT")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(image)) as decoded:
                width, height = decoded.size
                if max(width, height) > MAX_IMAGE_EDGE or width * height > MAX_IMAGE_PIXELS:
                    raise ValueError("TEXTURE_DIMENSIONS_LIMIT")
                expected = "PNG" if mime_type == "image/png" else "JPEG"
                if decoded.format != expected:
                    raise ValueError("TEXTURE_MIME_MISMATCH")
                decoded.verify()
            # Verify scans encoding integrity; load also checks the actual pixel stream.
            with Image.open(io.BytesIO(image)) as decoded:
                decoded.load()
    except ValueError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise ValueError("TEXTURE_DIMENSIONS_LIMIT") from None
    except Exception:
        raise ValueError("INVALID_TEXTURE_IMAGE") from None


def _index(items, index, code):
    if not isinstance(index, int) or isinstance(index, bool) or not 0 <= index < len(items):
        raise ValueError(code)
    return items[index]


def _accessor(document, binary, index, kind, components, integer=False):
    accessor = _index(document.get("accessors", []), index, "INVALID_TEXTURED_GLB_ACCESSOR")
    count = accessor.get("count")
    if accessor.get("type") != kind or accessor.get("sparse") or not isinstance(count, int):
        raise ValueError("TEXTURED_GLB_ACCESSOR_UNSUPPORTED")
    types = {5121: "<u1", 5123: "<u2", 5125: "<u4"} if integer else {5126: "<f4"}
    dtype = types.get(accessor.get("componentType"))
    from ..model_limits import MAX_DENSE_VERTICES, MAX_CANDIDATE_FACES
    if dtype is None or count < 1 or count > (3 * MAX_CANDIDATE_FACES if integer else MAX_DENSE_VERTICES) or accessor.get("normalized"):
        raise ValueError("TEXTURED_GLB_ACCESSOR_UNSUPPORTED")
    view = _index(document.get("bufferViews", []), accessor.get("bufferView"),
                  "INVALID_TEXTURED_GLB_BUFFER_VIEW")
    if view.get("buffer", 0) != 0:
        raise ValueError("TEXTURED_GLB_EMBEDDED_BUFFER_REQUIRED")
    item_bytes = np.dtype(dtype).itemsize
    stride = view.get("byteStride", components * item_bytes)
    relative = accessor.get("byteOffset", 0)
    start = view.get("byteOffset", 0) + relative
    end = relative + (count - 1) * stride + components * item_bytes
    if (not isinstance(stride, int) or stride < components * item_bytes
            or not isinstance(relative, int) or relative < 0
            or end > view.get("byteLength", 0)
            or start + end - relative > len(binary)):
        raise ValueError("INVALID_TEXTURED_GLB_ACCESSOR_RANGE")
    result = np.ndarray((count, components), dtype=dtype, buffer=binary,
                        offset=start, strides=(stride, item_bytes)).copy()
    if not np.all(np.isfinite(result)):
        raise ValueError("INVALID_TEXTURED_GLB_VALUES")
    return result


def load_textured_glb(raw):
    """Bounded multi-material scene adapter; imports lazily to avoid a data-model cycle."""
    from .gltf_scene import load_glb_appearance
    return load_glb_appearance(raw)

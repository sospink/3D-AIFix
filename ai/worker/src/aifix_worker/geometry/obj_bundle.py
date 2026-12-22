"""Read one OBJ/MTL resource bundle in memory; never extract or fetch resources."""
import io
from pathlib import PurePosixPath
import shlex
import stat
import zipfile

import numpy as np

from .appearance import (
    MaterialSlot, MAX_IMAGE_BYTES, MAX_MATERIALS, MAX_TOTAL_IMAGE_BYTES,
    appearance_from_slots, validate_image,
)
from .repair import triangulate_simple_polygon

MAX_ENTRIES = 256
MAX_UNPACKED_BYTES = 150 * 1024 * 1024
MAX_TEXT_BYTES = 100 * 1024 * 1024
ALLOWED_EXTENSIONS = {".obj", ".mtl", ".png", ".jpg", ".jpeg"}


def _safe_name(name):
    path = PurePosixPath(name)
    if (not name or "\\" in name or ":" in name or "\x00" in name or path.is_absolute()
            or any(part in ("", ".", "..") for part in name.split("/"))):
        raise ValueError("ZIP_UNSAFE_RESOURCE_PATH")
    return str(path)


def _relative(owner, reference):
    # References must themselves be clean relative paths, rather than a URL,
    # absolute path, parent traversal or a platform-dependent Windows path.
    reference = _safe_name(reference)
    parent = PurePosixPath(owner).parent
    return str(parent / reference) if str(parent) != "." else reference


def _read_archive(raw):
    try:
        archive = zipfile.ZipFile(io.BytesIO(raw))
        entries = archive.infolist()
        if not entries or len(entries) > MAX_ENTRIES:
            raise ValueError("ZIP_ENTRY_COUNT_LIMIT")
        total, names, result = 0, set(), {}
        for entry in entries:
            name = _safe_name(entry.filename.rstrip("/") if entry.is_dir() else entry.filename)
            if name.casefold() in names:
                raise ValueError("ZIP_DUPLICATE_RESOURCE_PATH")
            names.add(name.casefold())
            mode = entry.external_attr >> 16
            if stat.S_ISLNK(mode) or (stat.S_IFMT(mode) not in (0, stat.S_IFREG, stat.S_IFDIR)):
                raise ValueError("ZIP_SPECIAL_FILE_FORBIDDEN")
            if entry.flag_bits & 1:
                raise ValueError("ZIP_ENCRYPTED_RESOURCE_FORBIDDEN")
            if entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                raise ValueError("ZIP_COMPRESSION_UNSUPPORTED")
            total += entry.file_size
            if (total > MAX_UNPACKED_BYTES or entry.file_size < 0
                    or entry.file_size > max(1, entry.compress_size) * 200):
                raise ValueError("ZIP_EXPANSION_LIMIT")
            if entry.is_dir():
                continue
            extension = PurePosixPath(name).suffix.lower()
            if extension not in ALLOWED_EXTENSIONS:
                raise ValueError("ZIP_RESOURCE_TYPE_UNSUPPORTED")
            limit = MAX_IMAGE_BYTES if extension in (".png", ".jpg", ".jpeg") else MAX_TEXT_BYTES
            if entry.file_size > limit:
                raise ValueError("ZIP_RESOURCE_BYTES_LIMIT")
            with archive.open(entry) as resource:
                data = resource.read(limit + 1)
            if len(data) != entry.file_size or len(data) > limit:
                raise ValueError("ZIP_RESOURCE_BYTES_LIMIT")
            result[name] = data
        archive.close()
        return result
    except (zipfile.BadZipFile, RuntimeError, OSError, EOFError):
        raise ValueError("INVALID_OBJ_ZIP") from None


def _lines(raw):
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ValueError("OBJ_PACKAGE_UTF8_REQUIRED") from None
    for line in io.StringIO(text):
        if len(line) > 65_536:
            raise ValueError("OBJ_LINE_COMPLEXITY_LIMIT")
        try:
            tokens = shlex.split(line, comments=True, posix=True)
        except ValueError:
            raise ValueError("INVALID_OBJ_PACKAGE_LINE") from None
        if tokens:
            yield tokens


def _number(values, length, code):
    try:
        result = np.asarray(values, dtype=float)
    except (ValueError, TypeError):
        raise ValueError(code) from None
    if result.shape != (length,) or not np.all(np.isfinite(result)):
        raise ValueError(code)
    return result


def _read_mtl(resources, name):
    if name not in resources:
        raise ValueError("OBJ_MTL_RESOURCE_MISSING")
    materials, current = {}, None
    for tokens in _lines(resources[name]):
        key, values = tokens[0], tokens[1:]
        if key == "newmtl":
            if len(values) != 1 or values[0] in materials:
                raise ValueError("INVALID_OR_DUPLICATE_OBJ_MATERIAL")
            current = {"baseColorFactor": [1, 1, 1, 1], "roughnessFactor": 1,
                       "metallicFactor": 0, "image": None, "mimeType": None}
            materials[values[0]] = current
            if len(materials) > MAX_MATERIALS:
                raise ValueError("MATERIAL_COUNT_LIMIT")
        elif current is None:
            raise ValueError("OBJ_MTL_MATERIAL_REQUIRED")
        elif key == "Kd":
            colour = _number(values, 3, "INVALID_OBJ_MATERIAL")
            if np.any((colour < 0) | (colour > 1)):
                raise ValueError("INVALID_OBJ_MATERIAL")
            current["baseColorFactor"] = colour.tolist() + [1]
        elif key in ("Ns", "Pr", "Pm", "d", "Tr"):
            value = float(_number(values, 1, "INVALID_OBJ_MATERIAL")[0])
            if key == "Ns":
                if not 0 <= value <= 10000:
                    raise ValueError("INVALID_OBJ_MATERIAL")
                current["roughnessFactor"] = float(np.sqrt(2 / (value + 2)))
            elif key in ("Pr", "Pm"):
                if not 0 <= value <= 1:
                    raise ValueError("INVALID_OBJ_MATERIAL")
                current["roughnessFactor" if key == "Pr" else "metallicFactor"] = value
            elif value != (1 if key == "d" else 0):
                raise ValueError("OBJ_TRANSPARENT_MATERIAL_UNSUPPORTED")
        elif key == "map_Kd":
            if len(values) != 1 or values[0].startswith("-"):
                raise ValueError("OBJ_TEXTURE_OPTIONS_UNSUPPORTED")
            path = _relative(name, values[0])
            if path not in resources:
                raise ValueError("OBJ_TEXTURE_RESOURCE_MISSING")
            extension = PurePosixPath(path).suffix.lower()
            mime_type = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}.get(extension)
            validate_image(resources[path], mime_type)
            current["image"], current["mimeType"] = resources[path], mime_type
        elif key in ("Ka", "Ks", "Ke", "Ni", "illum"):
            # MTL's lighting model is not glTF PBR. Only its base colour and
            # Ns/Pr/Pm are transferred; the report explicitly records this scope.
            expected = 3 if key in ("Ka", "Ks", "Ke") else 1
            value = _number(values, expected, "INVALID_OBJ_MATERIAL")
            if key == "Ke" and np.any(value != 0):
                raise ValueError("OBJ_EMISSIVE_MATERIAL_UNSUPPORTED")
        else:
            raise ValueError("OBJ_MTL_FEATURE_UNSUPPORTED")
    return materials


def _obj_index(value, count):
    try:
        index = int(value)
    except ValueError:
        raise ValueError("INVALID_OBJ_INDEX") from None
    index = index - 1 if index > 0 else count + index
    if not value or value == "0" or not 0 <= index < count:
        raise ValueError("INVALID_OBJ_INDEX")
    return index


def load_obj_bundle(raw):
    resources = _read_archive(raw)
    objects = [name for name in resources if PurePosixPath(name).suffix.lower() == ".obj"]
    if len(objects) != 1:
        raise ValueError("ZIP_SINGLE_OBJ_REQUIRED")
    obj_name = objects[0]
    materials, loaded_libraries = {}, set()
    # Resolve libraries first; OBJ permits material declarations before vertices.
    for tokens in _lines(resources[obj_name]):
        if tokens[0] == "mtllib":
            if len(tokens) < 2:
                raise ValueError("OBJ_MTL_RESOURCE_MISSING")
            for value in tokens[1:]:
                name = _relative(obj_name, value)
                if name in loaded_libraries:
                    continue
                loaded_libraries.add(name)
                library = _read_mtl(resources, name)
                if set(library) & set(materials):
                    raise ValueError("INVALID_OR_DUPLICATE_OBJ_MATERIAL")
                materials.update(library)
                if len(materials) > MAX_MATERIALS:
                    raise ValueError("MATERIAL_COUNT_LIMIT")
    default = {"baseColorFactor": [1, 1, 1, 1], "roughnessFactor": 1, "metallicFactor": 0,
               "image": None, "mimeType": None}
    names = list(materials)
    slots = [MaterialSlot(value["image"], value["mimeType"],
                          {key: value[key] for key in ("baseColorFactor", "roughnessFactor", "metallicFactor")},
                          {"wrapS": 10497, "wrapT": 10497}) for value in materials.values()]
    total_images = sum(len(image) for image in {slot.image for slot in slots if slot.image})
    if total_images > MAX_TOTAL_IMAGE_BYTES:
        raise ValueError("TEXTURE_TOTAL_BYTES_LIMIT")
    vertices, texcoords, normals, faces, face_uv, face_material = [], [], [], [], [], []
    material_id = None
    for tokens in _lines(resources[obj_name]):
        key, values = tokens[0], tokens[1:]
        if key == "v":
            if len(values) == 4 and float(values[-1]) == 1:
                values = values[:3]
            vertices.append(_number(values, 3, "INVALID_OBJ_VERTEX"))
            if len(vertices) > 1_000_000:
                raise ValueError("MODEL_COMPLEXITY_LIMIT")
        elif key == "vt":
            if len(values) == 3 and float(values[-1]) == 0:
                values = values[:2]
            texcoords.append(_number(values, 2, "INVALID_OBJ_TEXCOORD"))
            if len(texcoords) > 1_500_000:
                raise ValueError("MODEL_COMPLEXITY_LIMIT")
        elif key == "vn":
            normals.append(_number(values, 3, "INVALID_OBJ_NORMAL"))
            if len(normals) > 1_500_000:
                raise ValueError("MODEL_COMPLEXITY_LIMIT")
        elif key == "usemtl":
            if len(values) != 1 or values[0] not in materials:
                raise ValueError("OBJ_UNKNOWN_MATERIAL")
            material_id = names.index(values[0])
        elif key == "f":
            if not 3 <= len(values) <= 2000:
                raise ValueError("OBJ_FACE_COMPLEXITY_LIMIT")
            if material_id is None:
                if "__default__" not in names:
                    if len(slots) >= MAX_MATERIALS:
                        raise ValueError("MATERIAL_COUNT_LIMIT")
                    names.append("__default__")
                    slots.append(MaterialSlot(None, None, {
                        field: default[field] for field in ("baseColorFactor", "roughnessFactor", "metallicFactor")
                    }, {}))
                material_id = names.index("__default__")
            indices, uv = [], []
            for value in values:
                corner = value.split("/")
                if len(corner) > 3:
                    raise ValueError("INVALID_OBJ_INDEX")
                indices.append(_obj_index(corner[0], len(vertices)))
                uv.append(texcoords[_obj_index(corner[1], len(texcoords))]
                          if len(corner) > 1 and corner[1] else None)
                if len(corner) > 2 and corner[2]:
                    _obj_index(corner[2], len(normals))
            if slots[material_id].image and any(value is None for value in uv):
                raise ValueError("OBJ_TEXTURE_UV_REQUIRED")
            uv = np.asarray([value if value is not None else [0, 0] for value in uv], dtype=float)
            # OBJ uses lower-left image coordinates; glTF's TEXCOORD origin is top-left.
            uv[:, 1] = 1 - uv[:, 1]
            if np.any(np.abs(uv) > 1e6):
                raise ValueError("INVALID_OBJ_TEXCOORD")
            if len(indices) == 3:
                triangles = [[0, 1, 2]]
            else:
                points = np.asarray([vertices[index] for index in indices])
                centered = points - points.mean(axis=0)
                _, _, basis = np.linalg.svd(centered, full_matrices=False)
                if np.max(np.abs(centered @ basis[2])) > max(np.ptp(points, axis=0).max(), 1) * 1e-6:
                    raise ValueError("OBJ_NON_PLANAR_POLYGON_UNSUPPORTED")
                triangles = triangulate_simple_polygon(centered @ basis[:2].T)
            for triangle in triangles:
                faces.append([indices[index] for index in triangle])
                face_uv.append(uv[triangle])
                face_material.append(material_id)
            if len(faces) > 500_000:
                raise ValueError("MODEL_COMPLEXITY_LIMIT")
        elif key not in ("mtllib", "o", "g", "s"):
            raise ValueError("OBJ_PACKAGE_FEATURE_UNSUPPORTED")
    if not vertices or not faces:
        raise ValueError("EMPTY_MODEL")
    metadata = {"resourcePackage": True, "resourceCount": len(resources),
                "objResource": obj_name, "sourceNormalsRecomputed": True,
                "materialConversion": "MTL_DIFFUSE_AND_NS_PR_PM_TO_PBR_NOT_FULL_PHOTOMETRY"}
    appearance = appearance_from_slots(np.asarray(face_uv), np.asarray(face_material), slots, metadata)
    return np.asarray(vertices), np.asarray(faces, dtype=np.int64), appearance

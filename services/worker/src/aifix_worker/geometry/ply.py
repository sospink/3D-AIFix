"""Bounded geometry-only PLY 1.0 ingestion.

No loader resolver or filename lookup is involved. Faces must be triangles or
simple convex planar quads; unsupported polygons are refused rather than
silently omitted or triangulated with an invalid fan.
"""
from dataclasses import dataclass, field
import io
import math
import struct

import numpy as np


MAX_HEADER_BYTES = 256 * 1024
MAX_LINE_BYTES = 64 * 1024
MAX_PROPERTIES = 64
# PLY's legacy spellings and sized aliases share the same binary representation.
TYPES = {
    "char": ("b", True), "int8": ("b", True),
    "uchar": ("B", True), "uint8": ("B", True),
    "short": ("h", True), "int16": ("h", True),
    "ushort": ("H", True), "uint16": ("H", True),
    "int": ("i", True), "int32": ("i", True),
    "uint": ("I", True), "uint32": ("I", True),
    "float": ("f", False), "float32": ("f", False),
    "double": ("d", False), "float64": ("d", False),
}
INTEGER_RANGES = {
    "b": (-128, 127), "B": (0, 255),
    "h": (-32768, 32767), "H": (0, 65535),
    "i": (-2147483648, 2147483647), "I": (0, 4294967295),
}


@dataclass
class Element:
    name: str
    count: int
    # (name, value type, optional list-count type)
    properties: list[tuple[str, str, str | None]] = field(default_factory=list)


def _header(raw: bytes, max_vertices: int, max_faces: int):
    stream = io.BytesIO(raw)
    if stream.readline(MAX_LINE_BYTES + 1).rstrip(b"\r\n") != b"ply":
        raise ValueError("INVALID_PLY_MAGIC")
    encoding, elements, seen = None, [], set()
    while True:
        line = stream.readline(MAX_LINE_BYTES + 1)
        if not line or len(line) > MAX_LINE_BYTES or stream.tell() > MAX_HEADER_BYTES:
            raise ValueError("PLY_HEADER_COMPLEXITY_LIMIT")
        try:
            tokens = line.decode("ascii").split()
        except UnicodeDecodeError as exc:
            raise ValueError("INVALID_PLY_HEADER_ENCODING") from exc
        if not tokens:
            raise ValueError("INVALID_PLY_HEADER")
        keyword = tokens[0]
        if keyword in ("comment", "obj_info"):
            # In particular, a comment mentioning TextureFile never resolves it.
            continue
        if keyword == "format":
            if encoding or elements or len(tokens) != 3 or tokens[2] != "1.0":
                raise ValueError("INVALID_PLY_FORMAT")
            encoding = tokens[1]
            if encoding not in ("ascii", "binary_little_endian", "binary_big_endian"):
                raise ValueError("UNSUPPORTED_PLY_ENCODING")
        elif keyword == "element":
            if not encoding or len(tokens) != 3 or tokens[1] in seen:
                raise ValueError("INVALID_PLY_ELEMENT")
            name = tokens[1]
            if name not in ("vertex", "face") or (
                    name == "vertex" and elements) or (
                    name == "face" and (not elements or elements[-1].name != "vertex")):
                raise ValueError("PLY_VERTEX_THEN_FACE_REQUIRED")
            try:
                count = int(tokens[2])
            except ValueError as exc:
                raise ValueError("INVALID_PLY_ELEMENT_COUNT") from exc
            if count < 0 or count > (max_vertices if name == "vertex" else max_faces):
                raise ValueError("MODEL_COMPLEXITY_LIMIT")
            elements.append(Element(name, count))
            seen.add(name)
        elif keyword == "property":
            if not elements or len(elements[-1].properties) >= MAX_PROPERTIES:
                raise ValueError("PLY_PROPERTY_COMPLEXITY_LIMIT")
            if len(tokens) == 3 and tokens[1] in TYPES:
                name, value_type, count_type = tokens[2], tokens[1], None
            elif len(tokens) == 5 and tokens[1] == "list":
                count_type, value_type, name = tokens[2:]
                if count_type not in TYPES or value_type not in TYPES or (
                        not TYPES[count_type][1] or not TYPES[value_type][1]):
                    raise ValueError("PLY_INTEGER_FACE_LIST_REQUIRED")
                if elements[-1].name != "face" or name not in (
                        "vertex_indices", "vertex_index"):
                    raise ValueError("PLY_ADDITIONAL_LIST_PROPERTY_UNSUPPORTED")
            else:
                raise ValueError("INVALID_PLY_PROPERTY")
            properties = elements[-1].properties
            if any(prop[0] == name for prop in properties):
                raise ValueError("DUPLICATE_PLY_PROPERTY")
            properties.append((name, value_type, count_type))
        elif keyword == "end_header":
            if len(tokens) != 1 or not encoding or not elements:
                raise ValueError("INVALID_PLY_HEADER")
            break
        else:
            raise ValueError("UNSUPPORTED_PLY_HEADER_DIRECTIVE")
    vertex = elements[0]
    if vertex.name != "vertex" or not {"x", "y", "z"}.issubset(
            {prop[0] for prop in vertex.properties}):
        raise ValueError("PLY_XYZ_COORDINATES_REQUIRED")
    if len(elements) != 2 or elements[1].count == 0:
        raise ValueError("PLY_POINT_CLOUD_REQUIRES_SURFACE_RECONSTRUCTION")
    indices = [prop for prop in elements[1].properties if prop[2]]
    if len(indices) != 1:
        raise ValueError("PLY_FACE_VERTEX_INDICES_REQUIRED")
    if vertex.count == 0:
        raise ValueError("EMPTY_MODEL")
    return encoding, elements, stream


def _ascii_scalar(token: bytes, value_type: str):
    code, integer = TYPES[value_type]
    try:
        value = int(token) if integer else float(token)
    except (ValueError, OverflowError) as exc:
        raise ValueError("INVALID_PLY_SCALAR") from exc
    if integer:
        lower, upper = INTEGER_RANGES[code]
        if not lower <= value <= upper:
            raise ValueError("PLY_INTEGER_OUT_OF_RANGE")
    elif not math.isfinite(value):
        raise ValueError("PLY_NON_FINITE_VALUE")
    return value


def _quad_triangles(indices, vertices):
    points = vertices[indices]
    scale = float(np.ptp(points, axis=0).max())
    if not math.isfinite(scale) or scale <= 0:
        raise ValueError("PLY_QUAD_MUST_BE_SIMPLE_CONVEX_PLANAR")
    local = (points - points[0]) / scale
    normal = np.cross(local[1], local[2])
    norm = float(np.linalg.norm(normal))
    if not math.isfinite(norm) or norm <= 1e-12:
        raise ValueError("PLY_QUAD_MUST_BE_SIMPLE_CONVEX_PLANAR")
    normal /= norm
    if abs(float(local[3] @ normal)) > 1e-6:
        raise ValueError("PLY_QUAD_MUST_BE_SIMPLE_CONVEX_PLANAR")
    edges = np.roll(local, -1, axis=0) - local
    turns = np.cross(edges, np.roll(edges, -1, axis=0)) @ normal
    if not np.all(turns > 1e-12):
        raise ValueError("PLY_QUAD_MUST_BE_SIMPLE_CONVEX_PLANAR")
    # Matches Three.js PLYLoader's documented quad diagonal and winding.
    a, b, c, d = indices
    return ((a, b, c), (a, c, d))


def load_ply(raw: bytes, max_vertices: int, max_faces: int):
    encoding, elements, stream = _header(raw, max_vertices, max_faces)
    vertices = np.empty((elements[0].count, 3), dtype=np.float64)
    faces = np.empty((min(elements[1].count * 2, max_faces), 3), dtype=np.int64)
    endian = "<" if encoding == "binary_little_endian" else ">"
    face_count = quad_count = 0

    def binary_scalar(value_type):
        code, integer = TYPES[value_type]
        size = struct.calcsize(code)
        payload = stream.read(size)
        if len(payload) != size:
            raise ValueError("TRUNCATED_PLY_DATA")
        value = struct.unpack(endian + code, payload)[0]
        if not integer and not math.isfinite(value):
            raise ValueError("PLY_NON_FINITE_VALUE")
        return value

    for element in elements:
        for row in range(element.count):
            tokens, token_index = None, 0
            if encoding == "ascii":
                line = stream.readline(MAX_LINE_BYTES + 1)
                if len(line) > MAX_LINE_BYTES:
                    raise ValueError("PLY_ROW_COMPLEXITY_LIMIT")
                tokens = line.split()
                if not tokens:
                    raise ValueError("TRUNCATED_PLY_DATA")

            def scalar(value_type):
                nonlocal token_index
                if tokens is None:
                    return binary_scalar(value_type)
                if token_index >= len(tokens):
                    raise ValueError("TRUNCATED_PLY_DATA")
                value = _ascii_scalar(tokens[token_index], value_type)
                token_index += 1
                return value

            values = {}
            for name, value_type, count_type in element.properties:
                if count_type:
                    count = scalar(count_type)
                    if count not in (3, 4):
                        raise ValueError("PLY_TRIANGLES_OR_CONVEX_QUADS_REQUIRED")
                    values[name] = [scalar(value_type) for _ in range(count)]
                else:
                    values[name] = scalar(value_type)
            if tokens is not None and token_index != len(tokens):
                raise ValueError("UNEXPECTED_PLY_ROW_DATA")
            if element.name == "vertex":
                vertices[row] = [values["x"], values["y"], values["z"]]
            else:
                indices = values.get("vertex_indices", values.get("vertex_index"))
                if any(index < 0 or index >= len(vertices) for index in indices):
                    raise ValueError("INVALID_VERTEX_OR_INDEX")
                if len(indices) == 4:
                    triangles = _quad_triangles(indices, vertices)
                    quad_count += 1
                else:
                    triangles = (indices,)
                if face_count + len(triangles) > max_faces:
                    raise ValueError("MODEL_COMPLEXITY_LIMIT")
                faces[face_count:face_count + len(triangles)] = triangles
                face_count += len(triangles)
    trailing = stream.read()
    if trailing and (encoding != "ascii" or trailing.strip()):
        raise ValueError("UNEXPECTED_PLY_TRAILING_DATA")
    extra_properties = sorted({
        name for element in elements for name, _, _ in element.properties
        if name not in ("x", "y", "z", "vertex_indices", "vertex_index")
    })
    return vertices, faces[:face_count], {
        "plyEncoding": encoding, "sourcePolygonCount": elements[1].count,
        "quadsTriangulated": quad_count, "ignoredPlyProperties": extra_properties,
        "vertexColorsPreserved": False, "sourceNormalsPreserved": False,
    }

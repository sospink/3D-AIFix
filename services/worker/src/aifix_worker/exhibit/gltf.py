"""Binary glTF access for the single-mesh exhibition retarget profile."""

import json
import struct
from pathlib import Path

import numpy as np

COMPONENTS = {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
DIMS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def _custom_data(value):
    if isinstance(value, dict):
        return bool(value.keys() & {"extensions", "extras", "extensionsRequired", "extensionsUsed"}) or any(
            _custom_data(child) for child in value.values()
        )
    return isinstance(value, list) and any(_custom_data(child) for child in value)


class Document:
    def __init__(self, file: Path, replace_motion: bool = False):
        if file.stat().st_size > 100 * 1024 * 1024:
            raise ValueError("EXHIBIT_MODEL_TOO_LARGE")
        blob = file.read_bytes()
        magic, version, total, n, kind = struct.unpack_from("<4s4I", blob)
        if (
            magic != b"glTF"
            or version != 2
            or total != len(blob)
            or kind != 0x4E4F534A
            or n > 2**22
        ):
            raise ValueError("EXHIBIT_INVALID_GLB")
        self.doc = j = json.loads(blob[20 : 20 + n])
        length, typ = struct.unpack_from("<II", blob, 20 + n)
        if typ != 0x004E4942 or n + 28 + length != total or len(j["buffers"]) != 1:
            raise ValueError("EXHIBIT_INVALID_BUFFER")
        self.bin = bytearray(blob[28 + n :])
        nodes = j["nodes"]
        replacing_skin = replace_motion and self._has_supported_skin(nodes)
        if replacing_skin:
            if _custom_data(j) or any("camera" in node for node in nodes):
                raise ValueError("EXHIBIT_RIG_UNSUPPORTED")
            # Positions and PBR attributes remain in their bind pose. The new
            # action replaces the existing skeleton on a previously published derivative.
            j["nodes"] = nodes = [{"mesh": 0}]
            j["scenes"] = [{"nodes": [0]}]
            j["scene"] = 0
            j.pop("skins")
            j.pop("animations")
        if (
            len(nodes) != 1
            or nodes[0] != {"mesh": 0}
            or len(j["meshes"]) != 1
            or len(j["meshes"][0]["primitives"]) != 1
            or j.get("skins")
            or j.get("animations")
            or any("uri" in x for x in j["buffers"] + j.get("images", []))
        ):
            raise ValueError("EXHIBIT_STATIC_MESH_REQUIRED")
        self.primitive = j["meshes"][0]["primitives"][0]
        if replace_motion:
            self.primitive["attributes"].pop("JOINTS_0", None)
            self.primitive["attributes"].pop("WEIGHTS_0", None)
        if replacing_skin:
            self._trim_rig_tail()

    def _trim_rig_tail(self):
        # This profile appends each rig after the source geometry and embedded images.
        # Trim only the suffix, so all surviving glTF indices and byte offsets stay valid.
        primitive = self.primitive
        live = list(primitive["attributes"].values())
        if "indices" in primitive:
            live.append(primitive["indices"])
        for target in primitive.get("targets", []):
            live.extend(target.values())
        accessors = self.doc["accessors"]
        if not live or any(type(i) is not int or not 0 <= i < len(accessors) for i in live):
            raise ValueError("EXHIBIT_INVALID_ACCESSOR")
        del accessors[max(live) + 1 :]
        view_ids = [image["bufferView"] for image in self.doc.get("images", [])]
        for accessor in accessors:
            if "bufferView" in accessor:
                view_ids.append(accessor["bufferView"])
            if "sparse" in accessor:
                sparse = accessor["sparse"]
                view_ids.extend((sparse["indices"]["bufferView"], sparse["values"]["bufferView"]))
        views = self.doc["bufferViews"]
        if not view_ids or any(type(i) is not int or not 0 <= i < len(views) for i in view_ids):
            raise ValueError("EXHIBIT_INVALID_BUFFER")
        del views[max(view_ids) + 1 :]
        end = 0
        for view in views:
            start, size = view.get("byteOffset", 0), view["byteLength"]
            if view["buffer"] != 0 or start < 0 or size <= 0 or start + size > len(self.bin):
                raise ValueError("EXHIBIT_INVALID_BUFFER")
            end = max(end, start + size)
        del self.bin[end:]

    def _has_supported_skin(self, nodes):
        return (
            len(nodes) == 10
            and nodes[0] == {"mesh": 0, "skin": 0}
            and all("mesh" not in node for node in nodes[1:])
            and [node.get("name") for node in nodes[1:]]
            == [
                "Body",
                "L_hip",
                "L_knee",
                "L_shoulder",
                "L_elbow",
                "R_hip",
                "R_knee",
                "R_shoulder",
                "R_elbow",
            ]
            and len(self.doc.get("skins", [])) == 1
            and bool(self.doc.get("animations"))
        )

    def array(self, index):
        a = self.doc["accessors"][index]
        v = self.doc["bufferViews"][a["bufferView"]]
        dt = np.dtype(COMPONENTS[a["componentType"]])
        dim = DIMS[a["type"]]
        stride = v.get("byteStride", dt.itemsize * dim)
        count = a["count"]
        offset = a.get("byteOffset", 0)
        if (
            count < 1
            or count > 6_000_000
            or offset < 0
            or stride < dt.itemsize * dim
            or v.get("buffer") != 0
            or offset + (count - 1) * stride + dt.itemsize * dim > v["byteLength"]
        ):
            raise ValueError("EXHIBIT_INVALID_ACCESSOR")
        return np.ndarray(
            (count, dim),
            dt,
            buffer=self.bin,
            offset=v.get("byteOffset", 0) + offset,
            strides=(stride, dt.itemsize),
        ).copy()

    def append(self, values, kind, component=5126, bounds=False):
        data = np.ascontiguousarray(values, dtype=COMPONENTS[component])
        self.bin.extend(bytes(-len(self.bin) % 4))
        views = self.doc["bufferViews"]
        views.append(dict(buffer=0, byteOffset=len(self.bin), byteLength=data.nbytes))
        self.bin.extend(data.tobytes())
        a = dict(bufferView=len(views) - 1, componentType=component, count=len(data), type=kind)
        if bounds:
            a.update(min=[float(data.min())], max=[float(data.max())])
        self.doc["accessors"].append(a)
        return len(self.doc["accessors"]) - 1

    def save(self, path):
        self.bin.extend(bytes(-len(self.bin) % 4))
        self.doc["buffers"][0]["byteLength"] = len(self.bin)
        hdr = json.dumps(self.doc, separators=(",", ":"), allow_nan=False).encode()
        hdr += b" " * (-len(hdr) % 4)
        path.write_bytes(
            struct.pack("<4s4I", b"glTF", 2, len(self.bin) + len(hdr) + 28, len(hdr), 0x4E4F534A)
            + hdr
            + struct.pack("<II", len(self.bin), 0x004E4942)
            + self.bin
        )

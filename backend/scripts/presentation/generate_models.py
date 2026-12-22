#!/usr/bin/env python3
"""Build three original textured everyday-object designs with controlled defects.

Run from the project root:
  ai/worker/.venv/bin/python backend/scripts/presentation/generate_models.py

Only damaged inputs enter backend/tests/fixtures/presentation. Complete design references
are isolated under .local/presentation-ground-truth and never passed to repair.
"""
from pathlib import Path
import hashlib
import json
import sys
import numpy as np
from glb import write_glb
from textures import colour_maps

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "ai/worker/src"))
from aifix_worker.geometry.pipeline import analyze_file, repair_file

OUTPUT = ROOT / "backend/tests/fixtures/presentation"
PRIVATE = ROOT / ".local/presentation-ground-truth"


def loft(profile, axes=(1, 1), segments=128, exponent=2, remove=None, symmetric=False):
    """Closed rounded-rectangle/circular loft; profile runs bottom to rim to floor."""
    theta = np.arange(segments) * 2 * np.pi / segments
    cos, sin = np.cos(theta), np.sin(theta)
    cos[np.abs(cos) < 1e-12] = 0
    sin[np.abs(sin) < 1e-12] = 0
    cross_x = np.sign(cos) * abs(cos) ** (2 / exponent) * axes[0]
    cross_z = np.sign(sin) * abs(sin) ** (2 / exponent) * axes[1]
    vertices, ring_indices, faces = [], [], []
    for radius, height, zone in profile:
        if radius == 0:
            ring_indices.append([len(vertices)])
            vertices.append([0, height, 0])
        else:
            ring_indices.append(list(range(len(vertices), len(vertices) + segments)))
            vertices.extend(np.stack((radius * cross_x, np.full(segments, height),
                                       radius * cross_z), axis=1).tolist())
    keep = []
    for row in range(len(profile) - 1):
        before, after = ring_indices[row], ring_indices[row + 1]
        for col in range(segments):
            following = (col + 1) % segments
            if len(before) == 1:
                patch = [[before[0], after[col], after[following]]]
            elif len(after) == 1:
                patch = [[before[col], after[0], before[following]]]
            else:
                a, b, c, d = before[col], after[col], after[following], before[following]
                # Opposite diagonal on the mirrored half makes the triangular
                # tessellation itself symmetric, not merely the vertex positions.
                patch = ([[a, b, d], [b, c, d]]
                         if symmetric and np.cos((col + .5) * 2 * np.pi / segments) < 0
                         else [[a, b, c], [a, c, d]])
            damaged = remove and remove(row, col, profile)
            faces.extend(patch)
            keep.extend([not damaged] * len(patch))
    vertices, faces = np.asarray(vertices), np.asarray(faces)
    triangles = vertices[faces]
    volume = np.einsum("ij,ij->i", triangles[:, 0],
                       np.cross(triangles[:, 1], triangles[:, 2])).sum() / 6
    if volume < 0:
        faces = faces[:, ::-1]
    return vertices, faces, np.asarray(keep, dtype=bool)


def walnut_tray():
    # 200 × 120 mm rounded rectangle. A continuous closed solid with a usable recess.
    profile = [(0, 0, "under")]
    profile += [(r, 0, "under") for r in np.linspace(.12, .96, 9)]
    profile += [(.99, 1.5, "outer"), (1, 4, "outer"), (1, 20, "outer"),
                (.995, 22.5, "rim"), (.98, 24, "rim"), (.93, 24, "rim"),
                (.91, 22, "inner"), (.90, 9, "inner"), (.88, 6, "floor")]
    profile += [(r, 6, "floor") for r in np.linspace(.82, .10, 13)]
    profile += [(0, 6, "floor")]

    def remove(row, col, points):
        r1, _, z1 = points[row]
        r2, _, z2 = points[row + 1]
        return z1 == z2 == "floor" and .27 <= (r1 + r2) / 2 <= .59 and 15 <= col < 29

    return loft(profile, axes=(100, 60), segments=128, exponent=5, remove=remove)


def celadon_holder():
    profile = [(0, 0, "under"), (24, 0, "under"), (33, 0, "under"),
               (36.5, 1, "base"), (38, 4, "base")]
    profile += [(38, y, "wall") for y in np.arange(8, 109, 4)]
    profile += [(37.8, 110, "rim"), (37, 112.5, "rim"),
                (35.8, 114, "rim"), (34.5, 113, "rim"), (34, 110, "inner")]
    profile += [(34, y, "inner") for y in np.arange(106, 9, -8)]
    profile += [(33, 8, "inner"), (31, 6, "floor"), (20, 6, "floor"), (0, 6, "floor")]

    def remove(row, col, points):
        _, y1, zone1 = points[row]
        _, y2, zone2 = points[row + 1]
        return zone1 == zone2 == "wall" and 32 <= min(y1, y2) and max(y1, y2) <= 80 and 10 <= col < 31

    return loft(profile, segments=128, remove=remove)


def marble_paperweight():
    # A sculpted low oval with a stable flat base, rather than an arbitrary cube.
    profile = [(0, 0, "base"), (.68, 0, "base"), (.83, 1.3, "round")]
    for angle in np.linspace(-.59, np.pi / 2, 39):
        height = (np.sin(angle) + .56) * (48 / 1.56)
        radius = np.cos(angle)
        if height <= 1.3 or radius < 1e-6:
            continue
        profile.append((radius, height, "round"))
    profile.append((0, 48, "top"))

    def remove(row, col, points):
        _, y1, z1 = points[row]
        _, y2, z2 = points[row + 1]
        # Strictly +X side. Its -X counterpart is intact and used only after approval.
        return z1 == z2 == "round" and 17 < min(y1, y2) and max(y1, y2) < 40 and 8 <= col < 24

    return loft(profile, axes=(50, 37), segments=128, remove=remove, symmetric=True)


CASES = [
    {
        "id": "walnut-tray", "name": "胡桃木桌面收纳托盘", "factory": walnut_tray,
        "texture": "walnut-basecolor.png", "material": {"name": "Oiled walnut", "roughness": .47},
        "uv": "tray", "strategy": "planar_patch_v1", "parameters": {},
        "description": "圆角长方形胡桃木托盘；内底板局部缺面，围边与背面完整。",
        "goal": "修复胡桃木收纳托盘内底板局部缺面。已标记的B001是设计生成的损坏区域，"
                "不是功能开口。请采用planar_patch_v1，依据边界平面测量补面，保留全部观测几何。"
                "保留现有木纹贴图；补片贴图仅作连续外观推断，不宣称真实原貌还原。",
    },
    {
        "id": "celadon-holder", "name": "青釉陶瓷桌面笔筒", "factory": celadon_holder,
        "texture": "celadon-basecolor.png", "material": {"name": "Celadon ceramic glaze", "roughness": .29},
        "uv": "cylinder", "strategy": "cylindrical_patch_v1", "parameters": {},
        "description": "厚壁青釉陶瓷笔筒；外壁中段局部缺面，上方容器开口与内壁保留。",
        "goal": "修复青釉笔筒外壁的局部缺面B001，保留顶部的容器开口及所有内壁。"
                "仅在实际圆柱邻域拟合通过时采用cylindrical_patch_v1，不得用平面盖板抹平曲面。"
                "保持全部观测顶点和面、保留青釉贴图，补片纹理只视为邻域推断。",
    },
    {
        "id": "marble-paperweight", "name": "云石椭圆桌面镇纸", "factory": marble_paperweight,
        "texture": "ivory-marble-basecolor.png", "material": {"name": "Honed ivory marble", "roughness": .34},
        "uv": "plane", "strategy": "mirror_patch_v1",
        "parameters": {"symmetryPlane": {"normal": [1, 0, 0], "offsetMm": 0,
                                         "source": "user_confirmed"}},
        "description": "扁椭圆云石镇纸，平底可站立；右侧局部曲面缺损，左侧完整。",
        "goal": "修复云石镇纸正X侧局部曲面缺面B001。该物品为设计生成的左右对称物品，"
                "用户明确确认x=0为对称平面、法向[1,0,0]指向缺失侧，采用mirror_patch_v1。"
                "只使用残缺输入中完整的负X侧补全正侧，不改动观测几何。"
                "保留原有大理石贴图；补片纹理为推断，不是实物纹理复原。",
    },
]


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    PRIVATE.mkdir(parents=True, exist_ok=True)
    colour_maps(OUTPUT / "textures")
    records = []
    for case in CASES:
        vertices, full_faces, keep = case["factory"]()
        folder = OUTPUT / case["id"]
        reference = PRIVATE / case["id"]
        folder.mkdir(exist_ok=True)
        reference.mkdir(exist_ok=True)
        texture = OUTPUT / "textures" / case["texture"]
        damaged = folder / "damaged.glb"
        write_glb(damaged, vertices, full_faces[keep], texture, case["material"], case["uv"])
        write_glb(reference / "complete-design.glb", vertices, full_faces,
                  texture, case["material"], case["uv"])
        # Validate only the uploaded damaged input with the real runtime algorithm.
        payload = {"assetVersionId": case["id"], "inputFormat": "glb", "units": "m", "upAxis": "Y"}
        analysis = analyze_file(damaged.read_bytes(), payload, reference / "analysis")
        measured = analysis.result["analysis"]
        assert len(measured["boundaryLoops"]) == 1, measured["boundaryLoops"]
        parameters = {"boundaryLoopId": "B001"} | case["parameters"]
        canonical = analysis.files["canonical"]
        repair = repair_file(canonical.read_bytes(), payload | {
            "inputFormat": canonical.suffix.removeprefix("."),
            "strategy": case["strategy"], "assumptionsConfirmed": True, "parameters": parameters,
        }, reference / "repair")
        quality = repair.result["quality"]
        assert quality["checksPassed"] and quality["after"]["boundaryEdgeCount"] == 0
        stats = {
            "id": case["id"], "name": case["name"], "description": case["description"],
            "damagedInput": str(damaged.relative_to(ROOT)),
            "texture": str(texture.relative_to(ROOT)),
            "inputSha256": hashlib.sha256(damaged.read_bytes()).hexdigest(),
            "units": "m", "upAxis": "Y", "strategy": case["strategy"],
            "parameters": parameters, "goal": case["goal"],
            "dimensionsMm": np.ptp(vertices, axis=0).round(3).tolist(),
            "completeDesignFaces": len(full_faces), "damagedFaces": int(keep.sum()),
            "removedFaces": int((~keep).sum()), "boundaryLoopId": "B001",
            "provenance": "PROCEDURAL_DESIGN_NOT_PHYSICAL_SCAN",
            "validation": {
                "usesOnlyDamagedInput": True, "observedGeometryPreserved": quality["observedFacesPreserved"],
                "canonicalFormat": canonical.suffix.removeprefix("."),
                "observedVerticesMaxDeltaMm": quality["observedVerticesMaxDeltaMm"],
                "patchFaceCount": quality["patchFaceCount"], "watertight": quality["after"]["watertight"],
                "runtimeChecksPassed": quality["checksPassed"], "shapeAccuracy": "NOT_EVALUATED",
                "appearance": quality.get("appearance"),
            },
        }
        (folder / "design.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2) + "\n")
        records.append(stats)
        print(f"PASS {case['id']}: {stats['damagedFaces']} faces, "
              f"patch {quality['patchFaceCount']}, observed delta {quality['observedVerticesMaxDeltaMm']}")
    (OUTPUT / "collection.json").write_text(json.dumps({
        "name": "案上 · 日用物品数字修复", "provenance": "PROCEDURAL_DESIGN",
        "materialScope": "embedded single-baseColor PNG; inferred patch appearance",
        "models": records,
    }, ensure_ascii=False, indent=2) + "\n")


if __name__ == "__main__":
    main()

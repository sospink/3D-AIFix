#!/usr/bin/env python3
"""Offline design contact sheet from real input/candidate geometry and texture bytes.

This small orthographic rasterizer is only an artifact inspection tool. It does
not alter models and is not used by the platform's real Three.js renderer.
"""
from pathlib import Path
import io
import json
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "ai/worker/src"))
from aifix_worker.geometry.pipeline import load_mesh


def normalized(value):
    value = np.asarray(value, dtype=float)
    return value / np.linalg.norm(value)


def rasterize(path: Path, width=650, height=420):
    mesh, _ = load_mesh(path.read_bytes(), "glb", "m", "Y")
    appearance = mesh.appearance
    texture = np.asarray(Image.open(io.BytesIO(appearance.image)).convert("RGB"))
    vertices = mesh.vertices
    centered = vertices - (vertices.min(axis=0) + vertices.max(axis=0)) / 2
    to_eye = normalized([2.1, 1.9, 2.8])
    right = normalized(np.cross([0, 1, 0], to_eye))
    up = np.cross(to_eye, right)
    camera = centered @ np.stack([right, up, to_eye]).T
    extent = np.ptp(camera, axis=0)
    scale = min(width * .84 / extent[0], height * .82 / extent[1])
    projected = np.stack([camera[:, 0] * scale + width / 2,
                          -camera[:, 1] * scale + height / 2 + 3,
                          camera[:, 2]], axis=1)
    image = np.full((height, width, 3), [24, 26, 27], dtype=float)
    depth = np.full((height, width), -np.inf)
    light = normalized([-.2, 1, 1.4])
    uv = appearance.face_uv
    for index, face in enumerate(mesh.faces):
        tri = projected[face]
        lower = np.maximum(np.floor(tri[:, :2].min(axis=0)).astype(int), 0)
        upper = np.minimum(np.ceil(tri[:, :2].max(axis=0)).astype(int), [width - 1, height - 1])
        if np.any(upper < lower):
            continue
        x0, y0 = lower
        x1, y1 = upper
        x, y = np.meshgrid(np.arange(x0, x1 + 1) + .5, np.arange(y0, y1 + 1) + .5)
        a, b, c = tri
        denominator = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(denominator) < 1e-10:
            continue
        wa = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / denominator
        wb = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / denominator
        wc = 1 - wa - wb
        z = wa * a[2] + wb * b[2] + wc * c[2]
        active = (wa >= 0) & (wb >= 0) & (wc >= 0) & (z > depth[y0:y1 + 1, x0:x1 + 1])
        if not active.any():
            continue
        mapped = wa[..., None] * uv[index, 0] + wb[..., None] * uv[index, 1] + wc[..., None] * uv[index, 2]
        u = np.mod(mapped[..., 0], 1)
        v = np.mod(mapped[..., 1], 1)
        tex_x = np.minimum((u * texture.shape[1]).astype(int), texture.shape[1] - 1)
        tex_y = np.minimum((v * texture.shape[0]).astype(int), texture.shape[0] - 1)
        world = vertices[face]
        normal = normalized(np.cross(world[1] - world[0], world[2] - world[0]))
        if normal @ to_eye < 0:
            normal = -normal
        # Mild directional shading leaves the designed albedo readable.
        shade = .45 + .55 * max(0, normal @ light)
        pixels = texture[tex_y, tex_x] * shade
        image[y0:y1 + 1, x0:x1 + 1][active] = pixels[active]
        depth[y0:y1 + 1, x0:x1 + 1][active] = z[active]
    return Image.fromarray(np.clip(image, 0, 255).astype(np.uint8))


def font(size):
    for path in ["/System/Library/Fonts/PingFang.ttc",
                 "/System/Library/Fonts/STHeiti Light.ttc"]:
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def main():
    collection = json.loads((ROOT / "backend/tests/fixtures/presentation/collection.json").read_text())
    image = Image.new("RGB", (1360, 1660), (20, 22, 23))
    draw = ImageDraw.Draw(image)
    draw.text((42, 30), "案上 / DESKTOP COLLECTION", font=font(32), fill=(240, 240, 235))
    draw.text((42, 80), "原创日用品模型 · 残缺输入与真实 CPU 修复输出", font=font(20), fill=(161, 165, 163))
    draw.text((42, 122), "残缺模型 / 带贴图", font=font(18), fill=(226, 230, 38))
    draw.text((712, 122), "规则修复候选 / 带贴图", font=font(18), fill=(226, 230, 38))
    for row, case in enumerate(collection["models"]):
        top = 170 + row * 480
        folder = ROOT / ".local/presentation-ground-truth" / case["id"]
        candidate = folder / "repair/candidate.glb"
        image.paste(rasterize(ROOT / case["damagedInput"]), (20, top))
        image.paste(rasterize(candidate), (690, top))
        draw.text((42, top + 425), case["name"], font=font(21), fill=(238, 239, 234))
        draw.text((712, top + 425), f"{case['strategy']}  ·  观测几何保持", font=font(17), fill=(161, 165, 163))
    draw.text((42, 1610), "设计生成样件，非真实扫描；补片纹理为邻域推断，不是原貌恢复。", font=font(17), fill=(147, 150, 149))
    output = ROOT / ".local/presentation-ground-truth/desktop-collection.png"
    image.save(output)
    print(output)


if __name__ == "__main__":
    main()

"""Deterministic, original colour maps for the desktop collection.

These are designed surface graphics, not photographs or recovered scan textures.
Only numpy and the Python standard library are needed.
"""
from pathlib import Path
import struct
import zlib
import numpy as np


def write_png(path: Path, rgb: np.ndarray):
    height, width, _ = rgb.shape
    pixels = np.clip(rgb, 0, 255).astype(np.uint8)

    def chunk(kind, payload):
        return (struct.pack(">I", len(payload)) + kind + payload
                + struct.pack(">I", zlib.crc32(kind + payload) & 0xffffffff))

    scanlines = b"".join(b"\x00" + row.tobytes() for row in pixels)
    data = b"\x89PNG\r\n\x1a\n"
    data += chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
    data += chunk(b"IDAT", zlib.compress(scanlines, 9))
    data += chunk(b"IEND", b"")
    path.write_bytes(data)


def colour_maps(folder: Path, size=1024):
    folder.mkdir(parents=True, exist_ok=True)
    y, x = np.mgrid[0:size, 0:size] / size
    rng = np.random.default_rng(20261207)
    grain = rng.normal(0, 1, (size, size))
    # Lengthwise growth rings, fine pores and broad walnut ribbon figure.
    flow = y + .055 * np.sin(x * 6.28) + .021 * np.sin(x * 19 + y * 5)
    rings = np.sin(flow * 240 + np.sin(x * 8) * 3)
    narrow = np.maximum(0, np.sin(flow * 660 + .9 * np.sin(x * 35))) ** 12
    figure = .5 * np.sin(x * 12 + y * 4) + .25 * np.sin(flow * 58)
    wood = (np.array([111, 70, 43]) + rings[..., None] * np.array([13, 10, 7])
            + figure[..., None] * np.array([18, 13, 8])
            - narrow[..., None] * np.array([18, 12, 7])
            + grain[..., None] * 1.8)
    # A darker underside finish occupies a separate atlas band. Missing floor
    # faces then reveal the underside rather than an identical coplanar colour.
    wood[y > .78] *= .39
    write_png(folder / "walnut-basecolor.png", wood)

    # Celadon glaze: a quiet mineral surface, tiny iron flecks and fine crazing.
    pool = np.sin(x * 17 + .7 * np.sin(y * 21)) * np.sin(y * 12 + x * 3)
    line_a = np.abs(np.sin(x * 102 + np.sin(y * 24) * 2.4))
    line_b = np.abs(np.sin(y * 114 + np.sin(x * 26) * 2.0))
    craze = np.exp(-np.minimum(line_a, line_b) ** 2 / .0005)
    fleck = (rng.random((size, size)) > .9975).astype(float)
    ceramic = (np.array([137, 174, 158]) + pool[..., None] * np.array([6, 9, 8])
               + grain[..., None] * .9 - craze[..., None] * np.array([8, 10, 9])
               - fleck[..., None] * np.array([27, 29, 23]))
    # Narrow cobalt-green kiln rings make the vessel feel intentionally designed.
    band = np.exp(-((y - .085) / .006) ** 2) + np.exp(-((y - .92) / .004) ** 2)
    ceramic -= band[..., None] * np.array([20, 32, 27])
    # Interior glaze occupies a separate band in the same single texture image.
    ceramic[y < .18] *= np.array([.48, .52, .51])
    write_png(folder / "celadon-basecolor.png", ceramic)

    # Warm ivory marble, with branching grey ribbons and occasional ochre veins.
    warp = (y * 4.6 + x * 2.1 + .10 * np.sin(x * 22)
            + .065 * np.sin(y * 35 + x * 17) + .03 * np.sin(x * 73 + y * 21))
    veins = np.abs(np.sin(warp * np.pi))
    dark = np.exp(-(veins / .11) ** 2)
    gold = np.exp(-((veins - .23) / .035) ** 2)
    cloud = np.sin(x * 7 + y * 13) * np.sin(y * 11) * 4
    marble = (np.array([221, 218, 207]) + cloud[..., None]
              - dark[..., None] * np.array([75, 72, 62])
              - gold[..., None] * np.array([18, 28, 43])
              + grain[..., None] * 1.15)
    write_png(folder / "ivory-marble-basecolor.png", marble)

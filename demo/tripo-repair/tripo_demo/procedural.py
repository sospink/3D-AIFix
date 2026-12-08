"""Deterministic synthetic vase; ground truth never enters an API request."""
from datetime import datetime, timezone
import hashlib
import uuid

import numpy as np
from scipy.interpolate import PchipInterpolator
import trimesh

from .config import DEMO, write_json


def vase_mesh():
    angular = 192
    theta = np.arange(angular) * 2 * np.pi / angular
    height, thickness = .18, .003
    profile = PchipInterpolator(
        [0, .05, .12, .25, .44, .62, .78, .88, .98, 1],
        np.array([30, 34, 37, 46, 53, 48, 31, 25, 28, 29]) / 1000)

    def rings(z, inner=False):
        t = z[:, None] / height
        angle = theta[None, :]
        radial = (profile(t) + (.0012 + .0027 * np.sin(np.pi * t)**2)
                  * np.cos(6 * angle - 2.6 * np.pi * t)
                  + .00065 * np.sin(np.pi * t)**2 * np.cos(18 * angle + 2 * np.pi * t)
                  + .0018 * np.sin(np.pi * t) * np.cos(angle + .2))
        if inner:
            radial -= thickness
        return np.stack([radial * np.cos(angle), radial * np.sin(angle),
                         np.broadcast_to(z[:, None], radial.shape)], axis=-1).reshape(-1, 3)

    outer_z, inner_z = np.linspace(0, height, 85), np.linspace(.004, height, 81)
    outer, inner = rings(outer_z), rings(inner_z, True)
    offset = len(outer)
    vertices = np.vstack([outer, inner, [[0, 0, 0], [0, 0, .004]]])
    faces = []

    def surface(levels, base, reverse=False):
        for layer in range(levels - 1):
            for j in range(angular):
                a, b = base + layer * angular + j, base + layer * angular + (j + 1) % angular
                c, d = a + angular, b + angular
                triangles = [[a, b, c], [b, d, c]]
                faces.extend([tri[::-1] for tri in triangles] if reverse else triangles)

    surface(len(outer_z), 0)
    surface(len(inner_z), offset, True)
    for j in range(angular):
        nxt = (j + 1) % angular
        faces.extend([[len(vertices) - 2, nxt, j],
                      [len(vertices) - 1, offset + j, offset + nxt]])
        oa, ob = (len(outer_z) - 1) * angular + j, (len(outer_z) - 1) * angular + nxt
        ia, ib = offset + (len(inner_z) - 1) * angular + j, offset + (len(inner_z) - 1) * angular + nxt
        faces.extend([[oa, ob, ia], [ob, ib, ia]])
    mesh = trimesh.Trimesh(vertices=vertices, faces=np.array(faces), process=False)
    if not mesh.is_watertight or not mesh.is_winding_consistent:
        raise ValueError("Synthetic truth must have closed, consistently oriented surface")
    return mesh


def prepare_vase():
    truth = vase_mesh()
    centers = truth.triangles_center
    t = centers[:, 2] / .18
    angle = np.arctan2(centers[:, 1], centers[:, 0])
    center_angle = .25 + .22 * np.sin(12 * t)
    delta = np.arctan2(np.sin(angle - center_angle), np.cos(angle - center_angle))
    ellipse = (delta / .95)**2 + ((t - .58) / .26)**2
    removed = ellipse < 1 + .14 * np.sin(9 * delta + 17 * t)
    damaged = truth.submesh([~removed], append=True, repair=False)
    missing = truth.submesh([removed], append=True, repair=False)
    folder = DEMO / ".run" / ("complex-vase-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
                              + "-" + uuid.uuid4().hex[:6])
    folder.mkdir(parents=True)
    for mesh, name in ((damaged, "input.glb"), (truth, "ground-truth.glb"),
                       (missing, "missing-truth.glb")):
        exported = mesh.copy()
        # GLB is displayed Y-up by Three.js and the production platform.
        exported.apply_transform([[1, 0, 0, 0], [0, 0, 1, 0],
                                  [0, -1, 0, 0], [0, 0, 0, 1]])
        (folder / name).write_bytes(exported.export(file_type="glb"))
    state = {
        "schemaVersion": 1, "synthetic": True, "case": "synthetic_twisted_vase",
        "label": "扭转多瓣花瓶 · 不规则侧壁缺损", "geometryUnits": "GLB_METRES", "upAxis": "Y",
        "groundTruthUploaded": False,
        "inputSha256": hashlib.sha256((folder / "input.glb").read_bytes()).hexdigest(),
        "baselineAcceptance": {"missing_surface_p95_mm": .25, "watertight": True,
                               "preserved_vertices_max_delta_mm": 1e-9},
        "construction": {"heightMm": 180, "nominalWallMm": 3,
                         "outerLobes": 6, "twistedFluting": True,
                         "truthFaces": len(truth.faces), "inputFaces": len(damaged.faces),
                         "removedFaceFraction": float(np.mean(removed)),
                         "functionalMouthPreserved": True,
                         "missingArea": "irregular side wall, both inner and outer shell",
                         "source": "procedural.py / synthetic, not a real scan"},
        "stages": {},
    }
    write_json(folder / "state.private.json", state, private=True)
    return folder

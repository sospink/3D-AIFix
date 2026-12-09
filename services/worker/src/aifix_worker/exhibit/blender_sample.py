"""Run inside Blender in background mode to sample one supported Tencent humanoid FBX."""

import json
import math
import sys
from pathlib import Path

import bpy


def sample(source, destination):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # Blender 5 ships its native FBX importer under wm; older versions
    # use the Python add-on registered under import_scene.
    if "fbx_import" in dir(bpy.ops.wm):
        bpy.ops.wm.fbx_import(filepath=str(source))
    else:
        bpy.ops.import_scene.fbx(filepath=str(source))
    frames = bpy.context.scene
    rigs = [
        obj
        for obj in frames.objects
        if obj.type == "ARMATURE" and obj.animation_data and obj.animation_data.action
    ]
    if len(rigs) != 1:
        raise ValueError("MOTION_RIG_UNSUPPORTED")
    rig = rigs[0]
    start, end = rig.animation_data.action.frame_range
    fps = frames.render.fps / frames.render.fps_base
    names = ["Pelvis"] + [
        f"{side}_{name}"
        for side in ("L", "R")
        for name in ("Hip", "Knee", "Ankle", "Shoulder", "Elbow", "Wrist")
    ]
    if (
        not 1 <= fps <= 120
        or not 1 <= end - start <= fps * 30
        or any(name not in rig.pose.bones for name in names)
    ):
        raise ValueError("MOTION_TRACK_UNSUPPORTED")
    samples = []
    for n in range(math.floor((end - start) * 30 / fps) + 1):
        cursor = start + n * fps / 30
        frames.frame_set(math.floor(cursor), subframe=cursor % 1)
        samples.append({k: list(rig.matrix_world @ rig.pose.bones[k].head) for k in names})
    destination.write_text(json.dumps(samples, allow_nan=False))


if __name__ == "__main__":
    source, destination = map(Path, sys.argv[sys.argv.index("--") + 1 :])
    sample(source, destination)

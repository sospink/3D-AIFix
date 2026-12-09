"""Calibrated, nine-joint sagittal animation profile for the archived Armadillo research mesh."""

import numpy as np


def smooth(values):
    v = np.clip(values, 0, 1)
    return v * v * (3 - 2 * v)


def attach(document, frames):
    positions = document.array(document.primitive["attributes"]["POSITION"])
    x, y, _ = positions.T
    times = document.append(np.arange(len(frames)) / 30, "SCALAR", bounds=True)
    coords = {k: np.array([frame[k] for frame in frames]) for k in frames[0]}
    if not 2 <= len(frames) <= 901 or any(
        v.shape != (len(frames), 3) or not np.isfinite(v).all() for v in coords.values()
    ):
        raise ValueError("MOTION_SAMPLES_INVALID")
    doc = document.doc
    pivots = []
    samplers = []
    channels = []

    def channel(node, prop, values, kind):
        channels.append(dict(sampler=len(samplers), target=dict(node=node, path=prop)))
        samplers.append(
            dict(input=times, output=document.append(values, kind), interpolation="LINEAR")
        )

    def joint(name, point, parent=None):
        point = np.array(point)
        node = len(doc["nodes"])
        local = point if parent is None else point - pivots[parent - 1]
        doc["nodes"].append(dict(name=name, translation=local.tolist()))
        pivots.append(point)
        if parent is not None:
            doc["nodes"][parent].setdefault("children", []).append(node)
        return node

    def angle(a, b):
        d = coords[b] - coords[a]
        return np.unwrap(np.arctan2(d[:, 1], -d[:, 2]))

    def bend(node, angles):
        zeros = np.zeros(len(frames))
        channel(
            node,
            "rotation",
            np.column_stack([-np.sin(angles / 2), zeros, zeros, np.cos(angles / 2)]),
            "VEC4",
        )

    root = joint("Body", [0, 0.015, 0])
    travel = coords["Pelvis"] - coords["Pelvis"][0]
    channel(root, "translation", travel[:, [0, 2, 1]] * 0.048 + pivots[0], "VEC3")
    leg = smooth((0.019 - y) / 0.022)
    arm = smooth((abs(x) - 0.018) / 0.022) * smooth((y - 0.019) / 0.023)
    weights = [1 - leg - arm]
    for side, sign in [("L_", 1), ("R_", -1)]:
        thigh = joint(side + "hip", [sign * 0.014, 0.012, 0], root)
        knee = joint(side + "knee", [sign * 0.019, -0.022, 0.004], thigh)
        shoulder = joint(side + "shoulder", [sign * 0.024, 0.059, 0], root)
        elbow = joint(side + "elbow", [sign * 0.042, 0.047, 0.008], shoulder)
        frac = smooth(0.5 + sign * x / 0.012)
        shin = smooth((-0.014 - y) / 0.017)
        forearm = smooth((abs(x) - 0.038) / 0.016)
        weights.extend(
            [
                leg * frac * (1 - shin),
                leg * frac * shin,
                arm * frac * (1 - forearm),
                arm * frac * forearm,
            ]
        )
        hip = angle(side + "Hip", side + "Knee")
        calf = angle(side + "Knee", side + "Ankle")
        upper = angle(side + "Shoulder", side + "Elbow")
        fore = angle(side + "Elbow", side + "Wrist")
        bend(thigh, np.clip(hip, -0.8, 0.8) * 0.8)
        bend(knee, np.clip(calf - hip, -1.1, 1.1) * 0.8)
        bend(shoulder, (upper - np.median(upper)) * 0.60)
        bend(elbow, ((fore - upper) - np.median(fore - upper)) * 0.45)
    dense = np.maximum(np.stack(weights, axis=1), 0)
    indices = np.argsort(dense, axis=1)[:, -4:]
    w = np.take_along_axis(dense, indices, axis=1)
    w /= w.sum(axis=1, keepdims=True)
    document.primitive["attributes"].update(
        JOINTS_0=document.append(indices, "VEC4", 5123), WEIGHTS_0=document.append(w, "VEC4")
    )
    inv = np.tile(np.eye(4), (len(pivots), 1, 1))
    inv[:, :3, 3] = -np.array(pivots)
    doc["skins"] = [
        dict(
            joints=list(range(1, len(pivots) + 1)),
            skeleton=root,
            inverseBindMatrices=document.append(inv.transpose(0, 2, 1).reshape(-1, 16), "MAT4"),
        )
    ]
    doc["nodes"][0]["skin"] = 0
    doc["scenes"][doc.get("scene", 0)]["nodes"].append(root)
    doc["animations"] = [
        dict(name="Tencent motion · Armadillo", channels=channels, samplers=samplers)
    ]

"""Offline PMP vs CGAL reference. The CGAL wheel lives in a separate interpreter."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time

import numpy as np


def cgal_fill(directory):
    from CGAL.CGAL_Polyhedron_3 import Polyhedron_3
    from CGAL.CGAL_Polygon_mesh_processing import triangulate_refine_and_fair_hole
    from importlib.metadata import version

    if version("CGAL") != "6.0.1.post202410241521":
        raise ValueError("CGAL version mismatch")
    with np.load(directory / "roi.npz") as data:
        ring, points, faces = data["ring"], data["points"], data["faces"]
    off = directory / "collar.off"
    with off.open("w") as stream:
        stream.write(f"OFF\n{len(points)} {len(faces)} 0\n")
        np.savetxt(stream, points, fmt="%.17g")
        np.savetxt(stream, faces, fmt="3 %d %d %d")
    mesh = Polyhedron_3(str(off))
    for i, v in enumerate(mesh.vertices()):
        p = v.point()
        if not np.array_equal([p.x(), p.y(), p.z()], points[i]):
            raise ValueError("CGAL input vertex remap")
        v.set_id(i)
    border = next(
        e
        for e in mesh.halfedges()
        if e.is_border()
        and e.vertex().id() == ring[0]
        and e.opposite().vertex().id() == ring[1]
    )
    cursor = border
    for v in np.roll(ring[::-1], 1):
        if cursor.vertex().id() != v:
            raise ValueError("CGAL ring mismatch")
        cursor = cursor.next()
    if cursor != border:
        raise ValueError("CGAL incomplete ring")
    added_faces, added_vertices = [], []
    # The SWIG API returns void even though the C++ fairing function returns a flag.
    triangulate_refine_and_fair_hole(mesh, border, added_faces, added_vertices)
    if not added_faces or border.is_border():
        raise ValueError("CGAL returned no closed patch")
    added = []
    for i, v in enumerate(added_vertices):
        p = v.point()
        added.append([p.x(), p.y(), p.z()])
        v.set_id(len(points) + i)
    patch = []
    for face in added_faces:
        edge = face.halfedge()
        patch.append(
            [
                edge.vertex().id(),
                edge.next().vertex().id(),
                edge.next().next().vertex().id(),
            ]
        )
    np.savez(
        directory / "cgal.npz",
        new=np.asarray(added).reshape(-1, 3),
        faces=np.asarray(patch),
    )


def compare(path, cgal_python, output):
    from aifix_worker.geometry.mesh_core import Mesh, boundary_loops
    from aifix_worker.geometry.multi_boundary import _collar, _fill_one, PMP_REVISION
    from aifix_worker.geometry.patch_quality import local_patch_quality
    from aifix_worker.geometry.pipeline import load_mesh
    from aifix_worker.geometry.topology_cleanup import (
        repeated_corner_mask,
        retained_mesh,
    )

    raw = path.read_bytes()
    source, _ = load_mesh(raw, path.suffix.lstrip("."), "m", "Y")
    report = {
        "sourceSha256": hashlib.sha256(raw).hexdigest(),
        "sourceFaces": len(source.faces),
        "pmpRevision": PMP_REVISION,
        "cgalWheel": "6.0.1.post202410241521",
        "scope": "Independent per-hole experiments versus all input faces; no ground truth",
        "loops": [],
    }
    mask = repeated_corner_mask(source)
    if mask.any():
        source = retained_mesh(source, mask)
    for index, loop in enumerate(boundary_loops(source), 1):
        collar = _collar(source, loop)
        used, faces, ring = collar
        record = {
            "id": f"B{index:03d}",
            "ringVertices": len(ring),
            "collarFaces": len(faces),
        }
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            np.savez(
                directory / "roi.npz",
                points=source.vertices[used],
                faces=faces,
                ring=ring,
            )
            for backend in ["PMP", "CGAL"]:
                start = time.monotonic()
                if backend == "PMP":
                    new, patch = _fill_one(source, collar, len(source.vertices), True)
                else:
                    subprocess.run(
                        [cgal_python, __file__, "--cgal-fill", tmp],
                        check=True,
                        timeout=120,
                    )
                    with np.load(directory / "cgal.npz") as result:
                        new = result["new"]
                        patch = np.r_[
                            used,
                            np.arange(
                                len(source.vertices), len(source.vertices) + len(new)
                            ),
                        ][result["faces"]]
                elapsed = time.monotonic() - start
                candidate = Mesh(
                    np.vstack([source.vertices, new]), np.vstack([source.faces, patch])
                )
                quality = local_patch_quality(source, candidate)
                record[backend] = {
                    "addedFaces": len(patch),
                    "addedVertices": len(new),
                    "secondsIncludingProcessIO": elapsed,
                    **quality,
                }
        report["loops"].append(record)
        output.write_text(json.dumps(report, indent=2))


if __name__ == "__main__":
    if sys.argv[1:2] == ["--cgal-fill"]:
        cgal_fill(Path(sys.argv[2]))
    else:
        p = argparse.ArgumentParser(description=__doc__)
        p.add_argument("source", type=Path)
        p.add_argument("cgal_python", type=Path)
        p.add_argument("output", type=Path)
        args = p.parse_args()
        compare(args.source, args.cgal_python, args.output)

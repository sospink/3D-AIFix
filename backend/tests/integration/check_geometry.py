#!/usr/bin/env python3
"""Independently parse downloaded OBJ candidates; do not trust quality JSON alone."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[3]
INPUTS = {
    "lid": "storage-lid-damaged.obj",
    "holder": "pen-holder-damaged.obj",
    "paperweight": "paperweight-damaged.obj",
}


def read_obj(path, z_up=False):
    vertices, faces = [], []
    for line in path.read_text().splitlines():
        parts = line.split()
        if not parts:
            continue
        if parts[0] == "v":
            x, y, z = (float(value) for value in parts[1:4])
            point = (x, z, -y) if z_up else (x, y, z)
            vertices.append(tuple(round(value, 7) for value in point))
        elif parts[0] == "f":
            indices = [int(value.split("/")[0]) for value in parts[1:]]
            if len(indices) != 3 or min(indices) < 1:
                raise AssertionError("Independent fixture/candidate check requires triangular OBJ")
            faces.append(tuple(index - 1 for index in indices))
    if not vertices or not faces:
        raise AssertionError("Downloaded candidate has no real vertices/faces")
    for face in faces:
        if max(face) >= len(vertices):
            raise AssertionError("Candidate face references invalid vertex")
    return vertices, faces


def oriented_face(points):
    a, b, c = points
    return min((a, b, c), (b, c, a), (c, a, b))


def face_coordinates(vertices, faces):
    return Counter(oriented_face(tuple(vertices[index] for index in face)) for face in faces)


def topology(vertices, faces):
    edges = Counter()
    for face in faces:
        for a, b in zip(face, face[1:] + face[:1]):
            edges[tuple(sorted((vertices[a], vertices[b])))] += 1
    return {
        "faceCount": len(faces), "vertexCount": len(vertices),
        "boundaryEdgeCount": sum(count == 1 for count in edges.values()),
        "nonManifoldEdgeCount": sum(count > 2 for count in edges.values()),
    }


def main():
    directories = [Path(arg) for arg in sys.argv[1:]]
    if not directories:
        raise SystemExit("Provide an actual .run/acceptance/<runId> directory")
    checks = []
    for directory in directories:
        report = json.loads((directory / "report.json").read_text())
        for item in report.get("cases", []):
            case = item["case"]
            original_path = ROOT / "backend/tests/fixtures/models" / INPUTS[case]
            candidate_path = directory / (case + "-candidate.obj")
            quality = json.loads((directory / (case + "-quality.json")).read_text())
            if hashlib.sha256(original_path.read_bytes()).hexdigest() != item["inputSha256"]:
                raise AssertionError("Acceptance input differs from independent fixture")
            if hashlib.sha256(candidate_path.read_bytes()).hexdigest() != item["candidateSha256"]:
                raise AssertionError("Downloaded candidate hash differs from accepted record")
            observed_vertices, observed_faces = read_obj(original_path, z_up=True)
            candidate_vertices, candidate_faces = read_obj(candidate_path)
            observed = face_coordinates(observed_vertices, observed_faces)
            candidate = face_coordinates(candidate_vertices, candidate_faces)
            if observed - candidate:
                raise AssertionError(case + ": original oriented geometry was removed or changed")
            if len(candidate_faces) <= len(observed_faces):
                raise AssertionError(case + ": no actual new faces were generated")
            if set(observed_vertices) - set(candidate_vertices):
                raise AssertionError(case + ": observed vertex positions changed")
            before = topology(observed_vertices, observed_faces)
            after = topology(candidate_vertices, candidate_faces)
            if after["boundaryEdgeCount"] >= before["boundaryEdgeCount"]:
                raise AssertionError(case + ": recomputed boundary count did not improve")
            if after["nonManifoldEdgeCount"] > before["nonManifoldEdgeCount"]:
                raise AssertionError(case + ": repair introduced nonmanifold edges")
            for key in ("faceCount", "boundaryEdgeCount", "nonManifoldEdgeCount"):
                if before[key] != quality["before"][key] or after[key] != quality["after"][key]:
                    raise AssertionError(case + ": quality report does not match actual geometry")
            checks.append({
                "case": case, "taskId": item["taskId"], "before": before, "after": after,
                "addedFaces": len(candidate_faces) - len(observed_faces),
                "observedOrientedFacesPreserved": True, "observedVerticesPreserved": True,
                "positionComparisonToleranceMm": 1e-7, "groundTruthAccuracyMeasured": False,
                "status": "PASS",
            })
    if not checks:
        raise AssertionError("No completed real cases found")
    result = {"source": "INDEPENDENT_DOWNLOADED_OBJ_PARSE", "checks": checks, "status": "PASS"}
    destination = ROOT / ".run/integration-geometry-result.json"
    destination.write_text(json.dumps(result, ensure_ascii=False, indent=2))
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

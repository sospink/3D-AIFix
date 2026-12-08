"""Real local P0/P1 workflow; creates labelled synthetic inputs, never adopts or archives.

Run with the Worker venv. Unknown issued requests stay recorded and are not reissued.
Reports contain no credentials, source truth or generated executable code.
"""
import argparse
import hashlib
import json
import time
from pathlib import Path
import uuid

import numpy as np
from aifix_worker.geometry.mesh_core import Mesh
from aifix_worker.geometry.pipeline import load_mesh
from acceptance import Session
from dev import ROOT, environment


def damaged_input(path):
    x, y = np.meshgrid(np.linspace(-12, 12, 33), np.linspace(-12, 12, 33))
    # Nonuniform observed sampling and a nonperiodic curved panel.
    x += .06*np.sin(y)
    z = .009*x*x + .005*y*y + .003*x*y + .08*np.sin(x/5)*np.cos(y/4)
    vertices = np.column_stack((x.ravel(), y.ravel(), z.ravel()))
    faces = []
    for row in range(32):
        for col in range(32):
            a = row*33+col
            faces.extend([[a, a+1, a+34], [a, a+34, a+33]])
    faces = np.asarray(faces)
    centres = vertices[faces].mean(axis=1)
    faces = faces[np.linalg.norm(centres[:, :2], axis=1) > 3.7]
    # Omit unused vertices: no invisible original surface can leak into the input.
    used, inverse = np.unique(faces, return_inverse=True)
    vertices, faces = vertices[used], inverse.reshape(-1, 3)
    angle = .55
    rotation = np.array([[1, 0, 0], [0, np.cos(angle), -np.sin(angle)],
                         [0, np.sin(angle), np.cos(angle)]])
    vertices = vertices @ rotation.T
    Mesh(vertices, faces).write_glb(path)


def run(folder, timeout):
    folder = folder.resolve()
    if not folder.is_relative_to((ROOT / ".run").resolve()):
        raise ValueError("Acceptance output must be inside project .run")
    folder.mkdir(parents=True, exist_ok=True)
    path = folder/"report.json"
    state = json.loads(path.read_text()) if path.exists() else {
        "source": "REAL_HTTP_SYNTHETIC_P0_P1", "adopted": False, "archived": False,
        "usesGroundTruth": False, "chainTransactions": False,
    }
    def save():
        path.write_text(json.dumps(state, ensure_ascii=False, indent=2))
    def wait(read, ready):
        deadline = time.monotonic()+timeout
        while time.monotonic() < deadline:
            value = read()
            if ready(value):
                return value
            if value.get("status") in ("FAILED", "CANCELLED"):
                raise RuntimeError(f"Terminal task: {value.get('errorCode', value['status'])}")
            time.sleep(2)
        raise TimeoutError("Task IDs retained; inspect before any further submission")
    env = environment()
    session = Session("http://127.0.0.1:8080/api/v1")
    session.login(env["APP_ADMIN_USERNAME"], env["APP_ADMIN_PASSWORD"])
    source = folder/"damaged-panel.glb"
    if not source.exists():
        damaged_input(source)
    digest = hashlib.sha256(source.read_bytes()).hexdigest()
    if state.get("inputSha256", digest) != digest:
        raise ValueError("Input changed")
    state["inputSha256"] = digest
    def once(field, request):
        if state.get(field):
            return state[field]
        if state.get(field+"Issued"):
            raise RuntimeError(f"{field} outcome unknown; inspect original request")
        state[field+"Issued"] = True
        save()
        state[field] = request()
        save()
        return state[field]
    try:
        project = once("project", lambda: session.request("/projects", "POST", {
            "name": "P0–P1局部自由曲面与反馈验收", "description": "非均匀合成曲面，仅输入残缺网格，无真值/采用/归档/上链。",
        }, expected=(201, 200)))
        asset = once("asset", lambda: session.request("/assets", "POST", multipart=({
            "projectId": project["id"], "name": "倾斜曲面板 · 局部非周期缺口", "units": "m", "upAxis": "Y",
            "sourceType": "LOCAL_IMPORT",
        }, source), expected=(201,)))
        asset_id = asset["id"]
        def ready_asset():
            return session.request(f"/assets/{asset_id}")
        def analyzed(value):
            return any(v["id"] == value["currentVersionId"] and v.get("analysis") for v in value["versions"])
        detail = wait(ready_asset, analyzed)
        if not state.get("preprocessed"):
            working = once("preparation", lambda: session.request(f"/assets/{asset_id}/working-versions", "POST", {
                "sourceVersionId": detail["currentVersionId"], "expectedCurrentVersionId": detail["currentVersionId"],
                "operation": "PREPROCESS", "requestId": str(uuid.uuid4()), "preprocessing": {
                    "denoiseIterations": 2, "maxDisplacementMm": .03, "featureAngleDegrees": 35,
                    "rotationDegrees": [0, 15, 0],
                },
            }, expected=(201, 200)))
            wait(lambda: session.request(f"/jobs/{working['taskId']}"), lambda value: value["status"] == "COMPLETED")
            state["preprocessed"] = True
            save()
        detail = wait(ready_asset, analyzed)
        version = next(v for v in detail["versions"] if v["id"] == detail["currentVersionId"])
        state["inputVersionId"] = version["id"]
        analysis = version["analysis"]
        state["preprocessing"] = analysis["preprocessing"]
        operation = next(x for x in analysis["preprocessing"]["operations"]
                         if x["operation"] == "FEATURE_PRESERVING_BILATERAL_FAIRING")
        assert operation["actualMaxDisplacementMm"] <= .030000001
        loop = next(x for x in analysis["boundaryLoops"] if
                    x["methodEligibility"].get("freeform_patch_v1", {}).get("eligible")
                    and x["perimeterMm"] < 50)
        boundary_id = loop["id"]
        state["analysis"] = analysis
        save()
        context_path = f"/assets/{asset_id}/versions/{version['id']}/context"
        if not state.get("contextSaved"):
            context = session.request(context_path)
            session.request(context_path, "PUT", {"revision": context["revision"], "selections": [
                {"boundaryLoopId": item["id"], "role": "REPAIR" if item["id"] == boundary_id else "OPENING",
                 "name": "待修复局部缺口" if item["id"] == boundary_id else "保留外轮廓", "note": ""}
                for item in analysis["boundaryLoops"]],
                "protectionNote": "保留全部已观测顶点与外轮廓，不使用任何完整真值。"})
            state["contextSaved"] = True
            save()
        goal = f"使用已实测适用的freeform_patch_v1修复{boundary_id}局部非周期双向弯曲缺口；保留外轮廓与观测几何。默认参数即可，不使用平面或圆柱替代曲面。"
        plan = once("plan", lambda: session.request(f"/assets/{asset_id}/plans", "POST", {"goal": goal}, expected=(201,)))
        def execute_plan(plan_id, key):
            planned = wait(lambda: session.request(f"/plans/{plan_id}"),
                           lambda value: value["status"] == "DRAFT")
            state[key+"Plan"] = planned
            save()
            if planned["draft"]["strategy"] != "freeform_patch_v1":
                raise RuntimeError("Planner did not select eligible freeform; retain evidence")
            job = once(key+"Job", lambda: session.request(f"/plans/{plan_id}/approve", "POST", {
                "assumptionsConfirmed": True, "parameters": planned["draft"].get("parameters", {}),
            }))
            finished = wait(lambda: session.request(f"/jobs/{job['id']}"),
                            lambda value: value["status"] == "COMPLETED")
            state[key+"Task"] = finished
            detail = ready_asset()
            candidate = next(v for v in detail["versions"] if v.get("taskId") == job["id"] and v["kind"] == "CANDIDATE")
            state[key+"Candidate"] = candidate
            save()
            quality = candidate["quality"]
            assert quality["observedVerticesMaxDeltaMm"] == 0 and quality["observedFacesPreserved"]
            assert quality["localPatchQuality"]["localIntersection"]["status"] == "PASS"
            assert quality["exportRoundtrip"]["checksPassed"]
            for file in candidate["files"]:
                raw = session.request(file["contentUrl"].removeprefix("/api/v1"), binary=True)
                assert hashlib.sha256(raw).hexdigest() == file["sha256"]
                (folder/f"{key}-{file['role']}.{file['format']}").write_bytes(raw)
            return job["id"]
        parent_task = execute_plan(plan["id"], "first")
        feedback_body = once("feedbackBody", lambda: {
            "requestId": str(uuid.uuid4()), "parentTaskId": parent_task, "goal": goal,
        })
        feedback = once("feedback", lambda: session.request(f"/assets/{asset_id}/repair-feedback", "POST",
                                                           feedback_body, expected=(201,)))
        same = session.request(f"/assets/{asset_id}/repair-feedback", "POST", feedback_body, expected=(201,))
        assert feedback == same
        state["feedbackIdempotencyPassed"] = True
        execute_plan(feedback["id"], "feedback")
        original_source = next(v for v in ready_asset()["versions"] if v["kind"] == "SOURCE")
        raw_file = original_source["files"][0]
        raw = session.request(raw_file["contentUrl"].removeprefix("/api/v1"), binary=True)
        assert hashlib.sha256(raw).hexdigest() == digest
        input_file = next(file for file in version["files"] if file["role"] == "canonical")
        input_raw = session.request(input_file["contentUrl"].removeprefix("/api/v1"), binary=True)
        mesh, _ = load_mesh(input_raw, input_file["format"], "mm", "Y")
        result, _ = load_mesh((folder/"feedback-candidate.obj").read_bytes(), "obj", "mm", "Y")
        assert np.allclose(mesh.vertices, result.vertices[:len(mesh.vertices)], atol=1e-10)
        assert np.array_equal(mesh.faces, result.faces[:len(mesh.faces)])
        state["downloadedObservedGeometryVerified"] = True
        state["originalSourceHashVerified"] = True
        state["viewer"] = f"http://localhost:3000/?page=studio&project={project['id']}&asset={asset_id}"
        state["status"] = "PASS"
        state.pop("error", None)
        save()
        print(json.dumps({key: state[key] for key in ("status", "viewer", "originalSourceHashVerified",
                                                       "downloadedObservedGeometryVerified")}, ensure_ascii=False))
    except Exception as error:
        state["status"] = "FAILED_OR_PENDING"
        state["error"] = str(error)
        save()
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT/".run/complex-p0-p1")
    parser.add_argument("--timeout", type=int, default=360)
    args = parser.parse_args()
    run(args.output, args.timeout)

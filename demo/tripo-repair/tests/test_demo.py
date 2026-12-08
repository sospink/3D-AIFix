from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
import hashlib
import json
import struct
import sys
import threading

import httpx
import numpy as np
import pytest
import trimesh

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tripo_demo.client import ApiFailure, SEGMENT, TripoClient
from tripo_demo.config import Config, DemoError, read_json, write_json
from tripo_demo.evaluate import distances, load_mesh
from tripo_demo.fixture_host import FixtureHost
from tripo_demo.viewer import Viewer
from tripo_demo.workflow import parts_from_glb, start, wait
from tripo_demo.procedural import vase_mesh


def config():
    return Config("private-unit-test-token", "https://unit.example/api/v1")


def seed(folder, stages=None):
    (folder / "input.glb").write_bytes(b"glTFunit-fixture")
    write_json(folder / "state.private.json", {
        "synthetic": True, "case": "unit-fixture", "label": "仅单元测试",
        "inputSha256": hashlib.sha256((folder / "input.glb").read_bytes()).hexdigest(),
        "groundTruthUploaded": False, "baselineAcceptance": {}, "stages": stages or {},
    }, private=True)


def test_config_does_not_expose_key(tmp_path):
    path = tmp_path / ".env.local"
    path.write_text('DASHSCOPE_API_KEY="private-unit-test-token"\n'
                    'TRIPO_API_BASE_URL=https://unit.example/api/v1\n')
    value = Config.load(path)
    assert value.api_key not in repr(value)
    assert value.api_key not in value.safe_message("error " + value.api_key)
    assert "signature" not in value.safe_message("bad https://oss.example/x?signature=secret")


@pytest.mark.parametrize("base", [
    "http://unit.example/api/v1", "https://unit.example/compatible-mode/v1",
    "https://u:p@unit.example/api/v1", "https://unit.example/api/v1?token=secret",
])
def test_invalid_api_origin_rejected(tmp_path, base):
    path = tmp_path / ".env.local"
    path.write_text("DASHSCOPE_API_KEY=test\nTRIPO_API_BASE_URL=" + base)
    with pytest.raises(DemoError):
        Config.load(path)


@pytest.mark.parametrize("status", [401, 403, 429, 503])
def test_no_automatic_post_retries(status):
    requests = []
    def handle(request):
        requests.append(request)
        return httpx.Response(status, json={"code": "DENIED", "message": "private-unit-test-token"})
    client = TripoClient(config(), httpx.MockTransport(handle))
    with pytest.raises(ApiFailure) as caught:
        client.submit(SEGMENT, {"model_url": "https://unit.example/model.glb"})
    assert len(requests) == 1
    assert config().api_key not in str(caught.value)
    client.close()


def test_bearer_never_forwarded_to_download_host(tmp_path):
    requests = []
    def handle(request):
        requests.append(request)
        return httpx.Response(200, content=b"glTF-unit-test")
    client = TripoClient(config(), httpx.MockTransport(handle))
    client.download("https://storage.example/model.glb?signature=private", tmp_path / "result.glb")
    assert "authorization" not in requests[0].headers
    client.close()


def test_submit_uses_documented_route_and_separate_input_parameters(tmp_path):
    seed(tmp_path, {"segment": {"status": "SUCCEEDED", "parts": ["real_part"],
                               "taskId": "predecessor-task"}})
    requests = []
    def handle(request):
        requests.append(request)
        return httpx.Response(200, json={"output": {"task_id": "new-task", "task_status": "PENDING"}})
    client = TripoClient(config(), httpx.MockTransport(handle))
    start(tmp_path, client, "completion", ["real_part"], "ai_completion")
    request = requests[0]
    assert request.url.path == "/api/v1/services/aigc/video-generation/3d-generation"
    body = json.loads(request.content)
    assert body["input"] == {"original_model_task_id": "predecessor-task"}
    assert body["parameters"]["part_names"] == ["real_part"]
    assert body["parameters"]["completion_mode"] == "ai_completion"
    assert "model_version" not in body["parameters"]
    assert request.headers["X-DashScope-Async"] == "enable"
    client.close()


def test_named_mesh_nodes_only(tmp_path):
    document = json.dumps({"nodes": [
        {"name": "root"}, {"name": "actual_part", "mesh": 0},
        {"name": "actual_part", "mesh": 1}, {"mesh": 2}, {"name": " ", "mesh": 3},
    ]}).encode()
    document += b" " * (-len(document) % 4)
    file = tmp_path / "parts.glb"
    file.write_bytes(b"glTF" + struct.pack("<IIII", 2, 20 + len(document),
                                          len(document), 0x4E4F534A) + document)
    assert parts_from_glb(file) == ["actual_part"]
    file.write_bytes(b"glTFbroken")
    with pytest.raises(DemoError):
        parts_from_glb(file)


def test_unknown_parts_rejected_before_any_cloud_request(tmp_path):
    seed(tmp_path, {"segment": {"status": "SUCCEEDED", "parts": ["real_part"],
                               "taskId": "unused-unit-task"}})
    client = TripoClient(config(), httpx.MockTransport(lambda _: pytest.fail("Unexpected cloud call")))
    with pytest.raises(DemoError, match="真实节点"):
        start(tmp_path, client, "completion", ["guessed_part"])
    with pytest.raises(DemoError, match="真实节点"):
        start(tmp_path, client, "completion", ["real_part", "real_part"])
    client.close()


def test_ambiguous_submission_never_reposted(tmp_path):
    seed(tmp_path, {"completion": {"status": "SUBMISSION_UNCONFIRMED"}})
    client = TripoClient(config(), httpx.MockTransport(lambda _: pytest.fail("Unexpected cloud call")))
    with pytest.raises(DemoError, match="重复"):
        start(tmp_path, client, "completion")
    with pytest.raises(DemoError, match="重复"):
        start(tmp_path, client, "completion", retry_terminal=True)
    client.close()


def test_documented_results_array_is_downloaded_and_parts_are_read(tmp_path):
    task_id = "00000000-0000-0000-0000-000000000001"
    seed(tmp_path, {"segment": {"status": "PENDING", "taskId": task_id}})
    document = json.dumps({"nodes": [{"name": "actual_body", "mesh": 0}]}).encode()
    document += b" " * (-len(document) % 4)
    glb = b"glTF" + struct.pack("<IIII", 2, 20 + len(document), len(document), 0x4E4F534A) + document
    def handle(request):
        if request.url.host == "storage.example":
            assert "authorization" not in request.headers
            return httpx.Response(200, content=glb)
        return httpx.Response(200, json={"output": {
            "task_id": task_id, "task_status": "SUCCEEDED",
            "results": [{"seg_model_url": "https://storage.example/seg.glb"}],
        }})
    client = TripoClient(config(), httpx.MockTransport(handle))
    result = wait(tmp_path, client, "segment", timeout=1, interval=0)
    assert result["stages"]["segment"]["parts"] == ["actual_body"]
    assert (tmp_path / "segmented.glb").read_bytes() == glb
    client.close()


def test_explicit_failed_retry_preserves_old_task_and_uses_configured_version(tmp_path):
    seed(tmp_path, {
        "segment": {"status": "SUCCEEDED", "parts": ["part"], "taskId": "seg-task"},
        "completion": {"status": "FAILED", "taskId": "failed-task", "errorCode": "InvalidParameter",
                       "response": {"output": {"task_status": "FAILED"}}},
    })
    requests = []
    def handle(request):
        requests.append(json.loads(request.content))
        return httpx.Response(200, json={"output": {"task_id": "new-task", "task_status": "PENDING"}})
    client = TripoClient(config(), httpx.MockTransport(handle))
    with pytest.raises(DemoError, match="重复"):
        start(tmp_path, client, "completion", ["part"])
    start(tmp_path, client, "completion", ["part"], retry_terminal=True)
    assert "model_version" not in requests[0]["parameters"]
    entry = read_json(tmp_path / "state.private.json")["stages"]["completion"]
    assert entry["attempts"][0]["taskId"] == "failed-task"
    assert entry["taskId"] == "new-task"
    client.close()


def test_request_timeout_retains_intent(tmp_path):
    seed(tmp_path, {"segment": {"status": "SUCCEEDED", "parts": ["real"],
                               "taskId": "unit-id"}})
    requests = []
    def handle(request):
        requests.append(request)
        raise httpx.ReadTimeout("unit network timeout", request=request)
    client = TripoClient(config(), httpx.MockTransport(handle))
    with pytest.raises(httpx.ReadTimeout):
        start(tmp_path, client, "completion", ["real"])
    state = read_json(tmp_path / "state.private.json")
    assert state["stages"]["completion"]["status"] == "SUBMISSION_UNCONFIRMED"
    assert len(requests) == 1
    client.close()


def test_geometry_distance_retains_millimetre_units():
    mesh = trimesh.Trimesh(vertices=[[-1, -1, .002], [1, -1, .002], [0, 1, .002]],
                           faces=[[0, 1, 2]], process=False)
    result = distances(np.array([[0., 0., 0.]]), mesh)
    assert result["p95Mm"] == pytest.approx(2.0)


def test_generated_complex_truth_is_closed_and_hollow():
    mesh = vase_mesh()
    assert mesh.is_watertight and mesh.is_winding_consistent
    assert len(mesh.faces) > 60000
    assert mesh.extents[2] == pytest.approx(.18)
    assert 0 < mesh.volume < np.prod(mesh.extents) / 2


def test_glb_scene_transforms_not_discarded(tmp_path):
    scene = trimesh.Scene()
    transform = np.eye(4)
    transform[:3, 3] = [.1, .2, .3]
    scene.add_geometry(trimesh.creation.box(extents=[.01, .02, .03]), transform=transform)
    path = tmp_path / "transformed.glb"
    path.write_bytes(scene.export(file_type="glb"))
    mesh = load_mesh(path)
    np.testing.assert_allclose(mesh.bounds.mean(axis=0), [.1, .2, .3], atol=1e-8)


@pytest.mark.parametrize("handler", [Viewer, FixtureHost])
def test_local_servers_never_serve_credentials_or_ground_truth_publicly(tmp_path, handler):
    seed(tmp_path)
    (tmp_path / "ground-truth.glb").write_bytes(b"glTFprivate-truth")
    (tmp_path / ".env.local").write_text("secret")
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(handler, run=tmp_path))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        origin = f"http://127.0.0.1:{server.server_port}"
        with httpx.Client() as http:
            for path in ("/.env.local", "/state.private.json", "/assets/state.private.json",
                         "/vendor/../../.env.local"):
                assert http.get(origin + path).status_code == 404
            if handler is FixtureHost:
                assert http.get(origin + "/assets/ground-truth.glb").status_code == 404
                sha = read_json(tmp_path / "state.private.json")["inputSha256"]
                path = f"/input/{sha}/damaged.glb"
                assert http.head(origin + path).status_code == 200
                ranged = http.get(origin + path, headers={"Range": "bytes=0-3"})
                assert ranged.status_code == 206 and ranged.content == b"glTF"
    finally:
        server.shutdown()
        server.server_close()


def test_manual_upload_is_local_and_does_not_submit(monkeypatch, tmp_path):
    import tripo_demo.web_jobs as jobs
    monkeypatch.setattr(jobs, "DEMO", tmp_path)
    monkeypatch.setattr(jobs, "TripoClient", lambda *_: pytest.fail("Upload must not call cloud"))
    manager = jobs.WebJobs()
    mesh = trimesh.creation.box(extents=[10, 20, 30])
    result = manager.upload(mesh.export(file_type="stl"), "my-damaged.stl", "mm")
    folder = manager.folder(result["runId"])
    assert result["report"]["ui"]["status"] == "READY"
    assert result["report"]["synthetic"] is False
    assert result["report"]["stages"] == {}
    assert not result["report"]["hasTruth"]
    np.testing.assert_allclose(load_mesh(folder / "input.glb").extents, [.01, .02, .03])
    with pytest.raises(DemoError):
        manager.upload(b"invalid", "bad.glb")
    with pytest.raises(DemoError):
        manager.folder("../private")


def test_launch_duplicate_and_unknown_submission_do_not_start_thread(monkeypatch, tmp_path):
    import tripo_demo.web_jobs as jobs
    monkeypatch.setattr(jobs, "DEMO", tmp_path)
    monkeypatch.setattr(jobs.Config, "load", lambda: config())
    manager = jobs.WebJobs()
    result = manager.upload(trimesh.creation.box().export(file_type="glb"), "box.glb")
    folder = manager.folder(result["runId"])
    manager.busy.add(folder.name)
    with pytest.raises(DemoError, match="运行中"):
        manager.launch(folder.name)
    manager.busy.clear()
    state = read_json(folder / "state.private.json")
    state["stages"] = {"segment": {"status": "SUBMISSION_UNCONFIRMED"}}
    write_json(folder / "state.private.json", state)
    with pytest.raises(DemoError, match="未确认"):
        manager.launch(folder.name)
    with pytest.raises(DemoError, match="实际分割"):
        state["stages"] = {}
        write_json(folder / "state.private.json", state)
        manager.launch(folder.name, parts=["guessed"])


def test_real_upload_without_truth_never_claims_shape_accuracy(tmp_path):
    from tripo_demo.evaluate import evaluate
    mesh = trimesh.creation.box(extents=[.01, .02, .03])
    for name in ("input", "segmented", "completed"):
        (tmp_path / f"{name}.glb").write_bytes(mesh.export(file_type="glb"))
    write_json(tmp_path / "state.private.json", {
        "synthetic": False, "case": "manual_upload", "label": "manual",
        "inputSha256": hashlib.sha256((tmp_path / "input.glb").read_bytes()).hexdigest(),
        "groundTruthUploaded": False, "stages": {"completion": {"status": "SUCCEEDED"}},
        "baselineAcceptance": {"missing_surface_p95_mm": .25,
                               "preserved_vertices_max_delta_mm": 1e-9, "watertight": True},
    })
    result = evaluate(tmp_path)
    assert result["missingSurface"] is None
    assert result["shapeAccuracy"] == "NOT_EVALUATED"
    assert result["verdict"] == "REQUIRES_HUMAN_REVIEW"
    assert not result["syntheticInput"]


def test_ui_post_requires_same_origin_and_object_body(tmp_path):
    class Manager:
        def launch(self, *_args, **_kwargs):
            pytest.fail("Invalid requests must not launch a task")
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Viewer, run=tmp_path, manager=Manager()))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        origin = f"http://127.0.0.1:{server.server_port}"
        with httpx.Client() as http:
            assert http.post(origin + "/api/start", json={}).status_code == 403
            assert http.post(origin + "/api/start", json={}, headers={"Origin": "https://elsewhere.example"}).status_code == 403
            response = http.post(origin + "/api/start", json=[], headers={"Origin": origin})
            assert response.status_code == 400 and "JSON" in response.json()["error"]
    finally:
        server.shutdown()
        server.server_close()


def test_web_requires_https_consent_and_reports_interrupted_worker(monkeypatch, tmp_path):
    import tripo_demo.web_jobs as jobs
    monkeypatch.setattr(jobs, "DEMO", tmp_path)
    monkeypatch.setattr(jobs.Config, "load", lambda: config())
    monkeypatch.setattr(jobs.MinioStore, "available", lambda: False)
    manager = jobs.WebJobs()
    uploaded = manager.upload(trimesh.creation.box().export(file_type="glb"), "box.glb")
    folder = manager.folder(uploaded["runId"])
    with pytest.raises(DemoError, match="公网模型URL"):
        manager.launch(folder.name)
    state = read_json(folder / "state.private.json")
    assert not state["stages"]
    state["ui"] = {"status": "RUNNING"}
    write_json(folder / "state.private.json", state)
    assert manager.report(folder)["ui"]["status"] == "ERROR"
    manager.busy.add(folder.name)
    assert manager.report(folder)["ui"]["status"] == "RUNNING"


def test_completion_version_is_independent_from_segmentation(tmp_path):
    from dataclasses import replace
    seed(tmp_path, {"segment": {"status": "SUCCEEDED", "parts": ["part"], "taskId": "segment-id"}})
    requests = []
    def handle(request):
        requests.append(json.loads(request.content))
        return httpx.Response(200, json={"output": {"task_id": "completion-id", "task_status": "PENDING"}})
    settings = replace(config(), model_version="v2.0-20260430",
                       completion_model_version="v1.0-20250506")
    client = TripoClient(settings, httpx.MockTransport(handle))
    try:
        start(tmp_path, client, "completion", ["part"])
        assert requests[0]["parameters"]["model_version"] == "v1.0-20250506"
        assert requests[0]["input"] == {"original_model_task_id": "segment-id"}
    finally:
        client.close()


def test_polling_and_worker_reports_can_write_atomically(tmp_path):
    from concurrent.futures import ThreadPoolExecutor
    path = tmp_path / "report.json"
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda value: write_json(path, {"value": value}), range(40)))
    assert read_json(path)["value"] in range(40)
    assert not list(tmp_path.glob("*.tmp"))


def test_minio_only_uploads_input_to_project_prefix(monkeypatch, tmp_path):
    import tripo_demo.minio_store as storage
    seed(tmp_path)
    (tmp_path / "ground-truth.glb").write_bytes(b"glTFnever-upload")
    uploaded = []
    class Client:
        def put_object(self, **params):
            uploaded.append({**params, "Body": params["Body"].read()})
        def generate_presigned_url(self, operation, Params, ExpiresIn):
            assert operation == "get_object" and ExpiresIn == 7200
            assert Params["Bucket"] == "reform-aifix"
            return "https://storage.example/reform-aifix/input.glb?signature=private"
        def close(self):
            pass
    monkeypatch.setattr(storage.boto3, "client", lambda *args, **kwargs: Client())
    store = storage.MinioStore({"S3_ENDPOINT": "https://storage.example",
                               "S3_BUCKET": "reform-aifix",
                               "S3_ACCESS_KEY": "test-only", "S3_SECRET_KEY": "test-only"})
    url = store.upload(tmp_path)
    assert len(uploaded) == 1
    assert uploaded[0]["Key"].startswith("tripo-demo/inputs/")
    assert uploaded[0]["Body"] == (tmp_path / "input.glb").read_bytes()
    assert "ACL" not in uploaded[0]
    assert read_json(tmp_path / "minio-input.private.json")["url"] == url
    assert (tmp_path / "minio-input.private.json").stat().st_mode & 0o777 == 0o600
    with pytest.raises(DemoError, match="本项目"):
        storage.MinioStore({"S3_ENDPOINT": "https://storage.example", "S3_BUCKET": "other"})


def test_http_is_only_allowed_for_explicit_minio_input_origin(tmp_path):
    from dataclasses import replace
    requests = []
    def handle(request):
        requests.append(request)
        return httpx.Response(200, content=b"glTFunit-fixture")
    client = TripoClient(replace(config(), input_http_origin="http://minio.example:19000"),
                         httpx.MockTransport(handle))
    try:
        url = "http://minio.example:19000/reform-aifix/input.glb?signature=private"
        with pytest.raises(DemoError):
            client.download(url, tmp_path / "output.glb")
        with pytest.raises(DemoError):
            client.download("http://other.example/file.glb", tmp_path / "input.glb", input_resource=True)
        client.download(url, tmp_path / "input.glb", input_resource=True)
        assert len(requests) == 1 and "authorization" not in requests[0].headers
    finally:
        client.close()


def test_radial_model_infers_modes_from_observations_instead_of_vase_constants():
    from tripo_demo.radial_repair import fit_shell
    angle = np.arange(96) * 2 * np.pi / 96
    height = np.repeat(np.arange(20, dtype=float), len(angle))
    theta = np.tile(angle, 20)
    radius = 30 + height * .01 + np.cos(3 * theta) + .2 * np.sin(7 * theta)
    vertices = np.column_stack((radius * np.cos(theta), height, radius * np.sin(theta)))
    model, report = fit_shell(vertices, np.arange(len(vertices)), np.zeros(2), 0., .9)
    assert report["inferredModes"] == [3, 7]
    assert report["holdoutRadialP95Mm"] < 1e-8
    predicted = model(np.array([.2]), np.array([10.5]))
    assert predicted[0] == pytest.approx(30 + .105 + np.cos(.6) + .2 * np.sin(1.4))


def test_radial_reconstruction_refuses_without_intact_observed_rings():
    from tripo_demo.radial_repair import fit_shell
    angle = np.arange(75) * 2 * np.pi / 96
    height = np.repeat(np.arange(20, dtype=float), len(angle))
    theta = np.tile(angle, 20)
    vertices = np.column_stack((30 * np.cos(theta), height, 30 * np.sin(theta)))
    with pytest.raises(DemoError, match="完整环向观测不足"):
        fit_shell(vertices, np.arange(len(vertices)), np.zeros(2), 0., .9)


def test_gpt_experiment_scope_change_stops_before_any_model_or_geometry_call(tmp_path):
    from tripo_demo.gpt_experiment import run
    source = tmp_path / "input.glb"
    source.write_bytes(b"unparsed-test-input")
    folder = tmp_path / "trial"
    folder.mkdir()
    write_json(folder / "state.private.json", {
        "inputSha256": hashlib.sha256(source.read_bytes()).hexdigest(),
        "arm": "gpt_plus_algorithm", "taskSpecSha256": "previous-declaration",
        "requestIssued": True,
    }, private=True)
    with pytest.raises(DemoError, match="实验任务声明已改变"):
        run(source, folder, "gpt_plus_algorithm", task_spec={
            "kind": "LOCAL_COUNTERPART_SCULPTURE", "task": "changed",
            "confirmedPriors": {}, "allowedBoundaryIds": ["B001"],
        })


def test_sculpture_viewer_serves_research_report_without_exposing_reference_source(tmp_path):
    write_json(tmp_path / "sculpture-report.json", {"license": "RESEARCH_ONLY"})
    (tmp_path / "input.glb").write_bytes(b"glTFresearch")
    (tmp_path / "reference-private.npz").write_bytes(b"hidden reference")
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Viewer, run=tmp_path))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{server.server_port}"
        with httpx.Client() as http:
            assert http.get(base + "/sculpture").status_code == 200
            report = http.get(base + "/assets/sculpture-report.json")
            assert report.json() == {"license": "RESEARCH_ONLY"}
            model = http.get(base + "/assets/input.glb")
            assert 'sculpture-damaged.glb' in model.headers["Content-Disposition"]
            assert http.get(base + "/assets/reference-private.npz").status_code == 404
            assert http.get(base + "/source/reference-private.npz").status_code == 404
    finally:
        server.shutdown()
        server.server_close()

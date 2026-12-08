from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, unquote, parse_qs
import json

from .config import DEMO, PROJECT, Config, DemoError, read_json

ASSETS = {"input.glb", "segmented.glb", "completed.glb", "ground-truth.glb",
          "missing-truth.glb", "report.json", "evaluation.json",
          "experimental-local.glb", "experimental-local-report.json",
          "experimental-local-evaluation.json", "experimental-gpt.glb",
          "experimental-gpt-evaluation.json", "sculpture-report.json"}


class Viewer(BaseHTTPRequestHandler):
    def __init__(self, *args, run, manager=None, **kwargs):
        self.run = run.resolve()
        self.manager = manager
        super().__init__(*args, **kwargs)

    def _folder(self):
        run_id = parse_qs(urlsplit(self.path).query).get("run", [None])[0]
        return self.manager.folder(run_id) if run_id and self.manager else self.run

    def _json(self, value, status=200):
        data = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        if path == "/api/state":
            try:
                from .workflow import public_report
                from .minio_store import MinioStore
                folder = self._folder()
                try:
                    Config.load()
                    configured = True
                except DemoError:
                    configured = False
                self._json({"runId": folder.name, "configured": configured,
                            "inputStorage": "PROJECT_MINIO" if MinioStore.available() else "TEMPORARY_LINK",
                            "localExperiment": {
                                "report": read_json(folder / "experimental-local-report.json"),
                                "evaluation": read_json(folder / "experimental-local-evaluation.json")
                                if (folder / "experimental-local-evaluation.json").is_file() else None,
                            } if (folder / "experimental-local-report.json").is_file() else None,
                            "gptExperiment": read_json(folder / "experimental-gpt-evaluation.json")
                            if (folder / "experimental-gpt-evaluation.json").is_file() else None,
                            "report": self.manager.report(folder) if self.manager else public_report(folder)})
            except (DemoError, OSError, ValueError):
                self._json({"error": "验证任务不存在或无法读取"}, 404)
            return
        if path == "/sculpture":
            file = DEMO / "web/sculpture.html"
            mime = "text/html; charset=utf-8"
        elif path == "/":
            file = DEMO / "web" / "index.html"
            mime = "text/html; charset=utf-8"
        elif path == "/sample.glb":
            file = DEMO / "models/complex-vase-damaged.glb"
            mime = "model/gltf-binary"
        elif path.startswith("/assets/") and path.removeprefix("/assets/") in ASSETS:
            try:
                file = self._folder() / path.removeprefix("/assets/")
            except DemoError:
                self.send_error(404)
                return
            mime = "application/json" if file.suffix == ".json" else "model/gltf-binary"
        elif path.startswith("/vendor/"):
            root = (PROJECT / "apps/web/node_modules/three").resolve()
            file = (root / path.removeprefix("/vendor/")).resolve()
            if not file.is_relative_to(root) or file.suffix != ".js":
                self.send_error(404)
                return
            mime = "text/javascript; charset=utf-8"
        else:
            self.send_error(404)
            return
        if not file.is_file():
            self.send_error(404)
            return
        data = file.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        if file.suffix == ".glb":
            names = {"input.glb": "complex-vase-damaged.glb",
                     "ground-truth.glb": "complex-vase-complete-reference.glb"}
            if (self._folder() / "sculpture-report.json").is_file():
                names["input.glb"] = "sculpture-damaged.glb"
            self.send_header("Content-Disposition", 'attachment; filename="' + names.get(file.name, file.name) + '"')
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_):
        pass

    def do_POST(self):
        # Cross-origin sites cannot spend a locally configured API key.
        allowed = {f"http://localhost:{self.server.server_port}",
                   f"http://127.0.0.1:{self.server.server_port}"}
        if self.headers.get("Origin") not in allowed or not self.manager:
            self._json({"error": "仅允许本机验证页面发起操作"}, 403)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 150 * 1024**2:
                raise DemoError("请求需非空且不超过150MiB")
            path = urlsplit(self.path).path
            if path == "/api/uploads":
                if self.headers.get_content_type() != "application/octet-stream":
                    raise DemoError("上传格式不正确")
                name = unquote(self.headers.get("X-File-Name", "model.glb"))
                units = self.headers.get("X-Model-Units", "mm")
                self._json(self.manager.upload(self.rfile.read(length), name, units), 201)
            elif path == "/api/start":
                if length > 16384:
                    raise DemoError("操作请求过大")
                body = json.loads(self.rfile.read(length))
                if not isinstance(body, dict):
                    raise DemoError("操作请求必须为JSON对象")
                parts = body.get("parts")
                if parts is not None and (not isinstance(parts, list)
                                          or any(not isinstance(p, str) for p in parts)):
                    raise DemoError("部件参数必须为字符串列表")
                if not isinstance(body.get("publicInput", False), bool):
                    raise DemoError("临时链接选项必须为布尔值")
                self._json(self.manager.launch(body.get("runId"), parts=parts,
                                               public_input=body.get("publicInput", False)), 202)
            else:
                self._json({"error": "未知操作"}, 404)
        except (DemoError, ValueError, OSError) as error:
            self._json({"error": str(error)[:400]}, 400)


def serve(folder: Path, port):
    from .web_jobs import WebJobs
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(Viewer, run=folder, manager=WebJobs()))
    print(f"手动上传与云端修复：http://localhost:{port}/", flush=True)
    server.serve_forever()

"""Loopback-only UI orchestration. A button starts tasks, never an upload alone."""
from dataclasses import replace
from datetime import datetime, timezone
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
import hashlib
import io
import json
import re
import shutil
import subprocess
import struct
import threading
import time
import uuid

import numpy as np
import trimesh

from .client import TripoClient
from .config import Config, DEMO, DemoError, read_json, write_json
from .fixture_host import FixtureHost
from .minio_store import MinioStore
from .workflow import public_report, save, start, wait


class WebJobs:
    def __init__(self):
        self.lock = threading.Lock()
        self.busy = set()

    def folder(self, run_id):
        if not isinstance(run_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", run_id):
            raise DemoError("非法验证任务ID")
        folder = DEMO / ".run" / run_id
        if not (folder / "state.private.json").is_file():
            raise DemoError("验证任务不存在")
        return folder

    def upload(self, data, filename, units="mm"):
        suffix = Path(filename).suffix.lower()
        if suffix not in (".glb", ".obj", ".stl", ".ply"):
            raise DemoError("当前支持GLB、OBJ、STL和有面的PLY")
        if not data or len(data) > 150_000_000:
            raise DemoError("输入必须非空且不超过150MB")
        if units not in ("mm", "m"):
            raise DemoError("单位仅支持mm或m")
        if suffix == ".glb":
            # Parse as bytes; no external local filesystem resolver for uploaded models.
            if data[:4] != b"glTF":
                raise DemoError("文件不是有效GLB")
            try:
                size, kind = struct.unpack_from("<II", data, 12)
                if kind != 0x4E4F534A or size > len(data) - 20:
                    raise ValueError()
                document = json.loads(data[20:20 + size])
                for resource in document.get("buffers", []) + document.get("images", []):
                    if resource.get("uri") and not resource["uri"].startswith("data:"):
                        raise DemoError("GLB需内嵌资源，不支持外部文件或网络链接")
            except (ValueError, struct.error, AttributeError, TypeError):
                raise DemoError("GLB结构不完整") from None
        try:
            scene = trimesh.load(io.BytesIO(data), file_type=suffix[1:], force="scene",
                                 process=False, skip_materials=True)
            mesh = scene.to_mesh()
            if not len(mesh.faces) or len(mesh.faces) > 1_000_000:
                raise DemoError("输入需有三角网格且不超过100万面")
            if not np.isfinite(mesh.vertices).all() or mesh.extents.max() <= 0:
                raise DemoError("模型坐标无效")
        except DemoError:
            raise
        except Exception:
            raise DemoError("模型解析失败；请检查格式和文件完整性") from None
        folder = DEMO / ".run" / ("manual-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
                                 + "-" + uuid.uuid4().hex[:8])
        folder.mkdir(parents=True)
        (folder / ("original" + suffix)).write_bytes(data)
        if suffix == ".glb":
            normalized = data
        else:
            if units == "mm":
                scene.apply_scale(.001)
            normalized = scene.export(file_type="glb")
        if len(normalized) > 150_000_000:
            raise DemoError("转换后的GLB超过Tripo文档150MB限制")
        (folder / "input.glb").write_bytes(normalized)
        sha = hashlib.sha256(normalized).hexdigest()
        reference = DEMO / "models/complex-vase-damaged.glb"
        is_synthetic = reference.exists() and hashlib.sha256(reference.read_bytes()).hexdigest() == sha
        if is_synthetic:
            shutil.copyfile(DEMO / "models/complex-vase-complete-reference.glb",
                            folder / "ground-truth.glb")
            known = DEMO / "models/complex-vase-missing-reference.glb"
            if known.is_file():
                shutil.copyfile(known, folder / "missing-truth.glb")
        state = {"schemaVersion": 1, "synthetic": is_synthetic, "case": "manual_upload",
                 "label": Path(filename).name[:120], "sourceFilename": Path(filename).name[:120],
                 "originalSha256": hashlib.sha256(data).hexdigest(), "inputSha256": sha,
                 "geometryUnits": "GLB_METRES", "groundTruthUploaded": False, "stages": {},
                 "baselineAcceptance": {"missing_surface_p95_mm": .25, "watertight": True,
                                        "preserved_vertices_max_delta_mm": 1e-9},
                 "ui": {"status": "READY", "message": "模型已上传到本地；点击开始后才会调用云端。"}}
        save(folder, state)
        return {"runId": folder.name, "report": public_report(folder)}

    def launch(self, run_id, *, parts=None, public_input=False):
        folder = self.folder(run_id)
        # Fail before spawning a task if the private service configuration is absent.
        config = Config.load()
        with self.lock:
            if self.busy:
                raise DemoError("已有一个云端验证任务运行中，请等待；不会并发重复提交")
            state = read_json(folder / "state.private.json")
            if (state["stages"].get("completion", {}).get("status") == "SUCCEEDED"
                    and (folder / "completed.glb").is_file() and state.get("evaluation")):
                raise DemoError("此任务已有完成结果，不会重复付费")
            for stage in state["stages"].values():
                if stage.get("status") in ("SUBMITTING", "SUBMISSION_UNCONFIRMED"):
                    raise DemoError("存在结果未确认的提交，禁止再次提交；请先核对原任务")
            if parts:
                available = state["stages"].get("segment", {}).get("parts", [])
                if not set(parts).issubset(available) or len(parts) != len(set(parts)):
                    raise DemoError("必须选择实际分割部件，不能猜测名称")
            segment = state["stages"].get("segment", {})
            if (not MinioStore.available() and not public_input and not config.model_url
                    and (not segment.get("taskId") or segment.get("status") in ("FAILED", "REJECTED"))):
                raise DemoError("Tripo文档要求公网模型URL；请勾选临时HTTPS读取授权后提交。私有OSS通道未验证可用，不再默认调用。")
            self.busy.add(run_id)
            state["ui"] = {"status": "RUNNING", "message": "准备上传并提交云端任务…"}
            save(folder, state)
        thread = threading.Thread(target=self._run, args=(folder, parts, public_input), daemon=True)
        thread.start()
        return {"runId": run_id, "started": True}

    def report(self, folder):
        with self.lock:
            report = public_report(folder)
            if report.get("ui", {}).get("status") == "RUNNING" and folder.name not in self.busy:
                report["ui"] = {
                    "status": "ERROR",
                    "message": "本机执行已中断；点击继续原任务会先查询已有云任务，不重复提交未确认请求。",
                }
            return report

    def _update(self, folder, status, message):
        state = read_json(folder / "state.private.json")
        state["ui"] = {"status": status, "message": message}
        save(folder, state)

    def _public_link(self, folder):
        binary = DEMO / ".run/bin/cloudflared"
        if not binary.is_file():
            raise DemoError("临时HTTPS组件未就绪；可取消公开链接选项使用百炼临时存储")
        # A separate loopback server exposes this input only, never the UI or environment.
        host = ThreadingHTTPServer(("127.0.0.1", 0), partial(FixtureHost, run=folder))
        threading.Thread(target=host.serve_forever, daemon=True).start()
        log_path = folder / "tunnel.private.log"
        log = log_path.open("w")
        process = subprocess.Popen([str(binary), "tunnel", "--url",
                                    f"http://127.0.0.1:{host.server_port}",
                                    "--no-autoupdate", "--protocol", "http2"],
                                   stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        cleanup = lambda: self._close_tunnel(process, host, log)
        try:
            deadline = time.monotonic() + 90
            while time.monotonic() < deadline:
                text = log_path.read_text(errors="replace")
                match = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", text)
                if match and "Registered tunnel connection" in text:
                    sha = read_json(folder / "state.private.json")["inputSha256"]
                    return match[0] + "/input/" + sha + "/damaged.glb", cleanup
                if process.poll() is not None:
                    break
                time.sleep(1)
            raise DemoError("临时HTTPS连接未建立；没有提交新的生成任务")
        except Exception:
            cleanup()
            raise

    @staticmethod
    def _close_tunnel(process, host, log):
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)
        host.shutdown()
        host.server_close()
        log.close()

    def _run(self, folder, parts, public_input):
        client, cleanup = None, None
        try:
            config = Config.load()
            state = read_json(folder / "state.private.json")
            stage = state["stages"].get("segment", {})
            if (stage.get("status") != "SUCCEEDED" or not stage.get("parts")
                    or not (folder / "segmented.glb").is_file()):
                if not stage.get("taskId") or stage.get("status") in ("FAILED", "REJECTED"):
                    if MinioStore.available():
                        self._update(folder, "RUNNING", "上传本次残缺输入至云端项目MinIO，并生成临时签名读取链接…")
                        store = MinioStore()
                        config = replace(config, model_url=store.upload(folder),
                                         input_http_origin=store.origin)
                    elif public_input:
                        self._update(folder, "RUNNING", "正在建立仅供云端读取本次模型的临时HTTPS链接…")
                        url, cleanup = self._public_link(folder)
                        config = replace(config, model_url=url)
                    client = TripoClient(config)
                    self._update(folder, "RUNNING", "上传残缺模型并提交云端分割…")
                    start(folder, client, "segment",
                          retry_rejected=stage.get("status") == "REJECTED",
                          retry_terminal=stage.get("status") == "FAILED")
                else:
                    client = TripoClient(config)
                self._update(folder, "RUNNING", "云端分割中，正在查询原任务；不会重复提交…")
                wait(folder, client, "segment", timeout=1200)
            if not client:
                client = TripoClient(config)
            state = read_json(folder / "state.private.json")
            available = state["stages"]["segment"]["parts"]
            if not parts and len(available) > 1:
                self._update(folder, "AWAITING_PARTS", "分割已完成，请在下方勾选缺损所在部件，再点击补全。")
                return
            completion = state["stages"].get("completion", {})
            if not completion.get("taskId") or completion.get("status") in ("FAILED", "REJECTED"):
                self._update(folder, "RUNNING", "提交选中部件的AI补全…")
                start(folder, client, "completion", parts, "ai_completion",
                      retry_rejected=completion.get("status") == "REJECTED",
                      retry_terminal=completion.get("status") == "FAILED")
            self._update(folder, "RUNNING", "云端AI补全中，完成后自动下载并显示结果…")
            wait(folder, client, "completion", timeout=1200)
            self._update(folder, "RUNNING", "补全产物已下载，正在计算几何对比…")
            from .evaluate import evaluate
            evaluate(folder)
            self._update(folder, "DONE", "云端结果已下载，可旋转查看、下载及对比；几何验收结论见下方。")
        except Exception as error:
            try:
                message = Config.load().safe_message(error)
            except DemoError:
                message = "服务配置未就绪"
            self._update(folder, "ERROR", message)
        finally:
            if client:
                client.close()
            if cleanup:
                cleanup()
            with self.lock:
                self.busy.discard(folder.name)

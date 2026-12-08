from pathlib import Path
from urllib.parse import urlsplit
import hashlib
import uuid
import time

import httpx

from .config import Config, DemoError

SEGMENT = "Tripo/Tripo-Segmentation"
COMPLETE = "Tripo/Tripo-MeshCompletion"
MODELS = {SEGMENT, COMPLETE}


class ApiFailure(DemoError):
    def __init__(self, status, code, message):
        self.status, self.code = status, code
        super().__init__(f"HTTP {status} / {code}: {message}")


class TripoClient:
    def __init__(self, config: Config, transport=None):
        self.config = config
        # No retries on billable POST. Never forward Bearer headers to object/CDN hosts.
        self.http = httpx.Client(timeout=60, follow_redirects=False, transport=transport)

    def close(self):
        self.http.close()

    def _request(self, method, path, *, body=None, params=None, resolve_oss=False):
        headers = {"Authorization": "Bearer " + self.config.api_key}
        if method == "POST":
            headers["X-DashScope-Async"] = "enable"
        if resolve_oss:
            headers["X-DashScope-OssResourceResolve"] = "enable"
        response = self.http.request(method, self.config.base_url + path,
                                     headers=headers, json=body, params=params)
        try:
            data = response.json()
        except ValueError:
            raise ApiFailure(response.status_code, "NON_JSON_RESPONSE", "服务未返回JSON") from None
        if not isinstance(data, dict):
            raise ApiFailure(response.status_code, "INVALID_RESPONSE", "响应类型不符合约定")
        if response.is_error or data.get("code"):
            raise ApiFailure(response.status_code, data.get("code", "HTTP_ERROR"),
                             self.config.safe_message(data.get("message", "请求失败")))
        return data

    def task(self, task_id):
        try:
            uuid.UUID(task_id)
        except (ValueError, TypeError):
            raise DemoError("非法任务ID") from None
        return self._request("GET", "/tasks/" + task_id)

    def submit(self, model, content, *, parameters=None, resolve_oss=False):
        if model not in MODELS:
            raise DemoError("验证工具只允许分割和补全两种任务")
        payload = {"model": model, "input": content}
        if parameters is not None:
            payload["parameters"] = parameters
        return self._request("POST", "/services/aigc/video-generation/3d-generation",
                             body=payload, resolve_oss=resolve_oss)

    def temporary_upload(self, source: Path):
        response = self._request("GET", "/uploads",
                                 params={"action": "getPolicy", "model": SEGMENT})
        policy = response.get("data", {})
        host = policy.get("upload_host", "")
        url = urlsplit(host)
        if url.scheme != "https" or not url.hostname or not url.hostname.endswith(".aliyuncs.com"):
            raise DemoError("上传凭证中的OSS地址不符合预期")
        required = ("upload_dir", "oss_access_key_id", "policy", "signature")
        if any(not policy.get(field) for field in required):
            raise DemoError("临时上传凭证字段缺失")
        if source.stat().st_size > min(150, policy.get("max_file_size_mb", 150)) * 1024**2:
            raise DemoError("测试输入超出服务限制")
        key = policy["upload_dir"].rstrip("/") + "/" + uuid.uuid4().hex + "/" + source.name
        fields = {"OSSAccessKeyId": policy["oss_access_key_id"], "policy": policy["policy"],
                  "Signature": policy["signature"], "key": key, "success_action_status": "200",
                  "x-oss-object-acl": policy.get("x_oss_object_acl", "private"),
                  "x-oss-forbid-overwrite": str(policy.get("x_oss_forbid_overwrite", "true"))}
        with source.open("rb") as stream:
            uploaded = self.http.post(host, data=fields,
                                      files={"file": (source.name, stream, "application/octet-stream")})
        if uploaded.status_code not in (200, 201, 204):
            raise ApiFailure(uploaded.status_code, "OSS_UPLOAD_FAILED", "私有临时上传失败，未提交生成任务")
        return {"modelUrl": "oss://" + key, "acl": fields["x-oss-object-acl"],
                "expiresSeconds": policy.get("expire_in_seconds"),
                "inputSha256": hashlib.sha256(source.read_bytes()).hexdigest(),
                "method": "DASHSCOPE_TEMPORARY_OSS_RESOURCE_RESOLVER"}

    def download(self, url, destination: Path, *, input_resource=False):
        for attempt in range(3):
            try:
                return self._download_once(url, destination, input_resource=input_resource)
            except httpx.TransportError:
                if attempt == 2:
                    raise
                time.sleep(1 + attempt * 2)

    def _download_once(self, url, destination: Path, *, input_resource=False):
        parsed = urlsplit(url)
        allowed_http = (input_resource and self.config.input_http_origin
                        and parsed.scheme == "http"
                        and f"{parsed.scheme}://{parsed.netloc}" == self.config.input_http_origin)
        if (parsed.scheme != "https" and not allowed_http) or not parsed.hostname or parsed.username or parsed.password:
            raise DemoError("云端模型下载地址必须为无账号信息的HTTPS URL")
        temp = destination.with_suffix(".part")
        size = 0
        try:
            with self.http.stream("GET", url) as response:
                if response.status_code != 200:
                    raise ApiFailure(response.status_code, "DOWNLOAD_FAILED", "模型下载未成功")
                with temp.open("wb") as stream:
                    for chunk in response.iter_bytes(65536):
                        size += len(chunk)
                        if size > 200 * 1024**2:
                            raise DemoError("云端产物超过200MiB验证限制")
                        stream.write(chunk)
            with temp.open("rb") as stream:
                magic = stream.read(4)
            if magic != b"glTF":
                raise DemoError("服务产物不是GLB，本验证工具不会把其他格式伪装成GLB")
            temp.replace(destination)
        finally:
            temp.unlink(missing_ok=True)
        return {"bytes": size, "sha256": hashlib.sha256(destination.read_bytes()).hexdigest()}

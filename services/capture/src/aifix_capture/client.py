"""Cookie + per-request CSRF API client; redirects and environment proxies are disabled."""
from __future__ import annotations

import ipaddress
from typing import Any
from urllib.parse import urlsplit, urlunsplit

import httpx

from .errors import ConfigurationError, RetryLater, StopSync

CHUNK_BYTES = 8 * 1024 * 1024
MAX_BYTES = 100 * 1024 * 1024


def endpoint(value: str) -> str:
    try:
        parts = urlsplit(value)
        host = parts.hostname
        port = parts.port
    except ValueError as error:
        raise ConfigurationError("API端点格式无效。") from error
    if not host or parts.username or parts.password or parts.query or parts.fragment:
        raise ConfigurationError("API端点不能包含账号、密码、查询参数或片段。")
    if any(ord(char) < 33 or char in "\\%" for char in host):
        raise ConfigurationError("API主机名格式无效。")
    loopback = host.lower() == "localhost"
    try:
        loopback = loopback or ipaddress.ip_address(host).is_loopback
    except ValueError:
        pass
    if parts.scheme not in ("http", "https") or (parts.scheme == "http" and not loopback):
        raise ConfigurationError("远程API必须使用HTTPS；HTTP仅允许本机回环地址。")
    path = parts.path.rstrip("/")
    if path not in ("", "/api/v1"):
        raise ConfigurationError("API端点仅接受站点根路径或/api/v1。")
    authority = f"[{host.lower()}]" if ":" in host else host.lower()
    if port is not None:
        authority += f":{port}"
    return urlunsplit((parts.scheme, authority, "/api/v1", "", ""))


def status_error(status: int) -> StopSync | RetryLater:
    messages = {
        400: ("INVALID_INPUT", "平台拒绝此文件或导入设置，请检查格式、单位和坐标。"),
        401: ("AUTH_EXPIRED", "认证失败或登录失效；已停止同步，请重新运行并登录。"),
        403: ("FORBIDDEN", "当前权限或安全校验无效；已停止同步，请核对账号权限。"),
        404: ("NOT_FOUND", "项目或上传会话不存在或无权读取；已停止同步。"),
        409: ("CONFLICT", "平台状态冲突；请检查项目归档、会话过期或幂等设置后重试。"),
        413: ("TOO_LARGE", "文件超过平台上传限制；已停止同步。"),
        429: ("RATE_LIMIT", "平台请求限流或上传配额已满；已停止自动尝试。"),
    }
    if status in messages:
        return StopSync(*messages[status])
    if 500 <= status < 600:
        return RetryLater("平台暂时不可用；已保留原会话，稍后可恢复。")
    return StopSync("HTTP_ERROR", "平台返回不支持的响应；已停止同步。")


class Api:
    def __init__(self, base: str, *, transport: httpx.BaseTransport | None = None):
        self.base = endpoint(base)
        try:
            self.http = httpx.Client(
                base_url=self.base + "/", follow_redirects=False, trust_env=False,
                timeout=httpx.Timeout(60, connect=10), transport=transport,
            )
        except httpx.InvalidURL as error:
            raise ConfigurationError("API端点格式无效。") from error
        self.username = ""

    def close(self) -> None:
        self.http.close()

    def _request(self, method: str, path: str, **kwargs: Any) -> Any:
        headers = dict(kwargs.pop("headers", {}))
        if method not in ("GET", "HEAD"):
            csrf = self._request("GET", "auth/csrf")
            if not isinstance(csrf, dict) or not isinstance(csrf.get("headerName"), str) \
                    or not isinstance(csrf.get("token"), str):
                raise StopSync("PROTOCOL", "平台安全校验响应无效。")
            name = csrf["headerName"]
            if name.lower() not in ("x-csrf-token", "x-xsrf-token"):
                raise StopSync("PROTOCOL", "平台安全校验响应无效。")
            headers[name] = csrf["token"]
        try:
            response = self.http.request(method, path, headers=headers, **kwargs)
        except httpx.HTTPError as error:
            raise RetryLater("连接中断；已保留幂等键和上传会话。") from error
        if response.status_code == 204:
            return None
        if not response.is_success:
            raise status_error(response.status_code)
        try:
            body = response.json()
            if not isinstance(body, dict) or "data" not in body:
                raise ValueError
            return body["data"]
        except (ValueError, TypeError) as error:
            raise StopSync("PROTOCOL", "平台响应格式无效，未继续上传。") from error

    def login(self, username: str, password: str) -> str:
        if not username.strip() or not password:
            raise ConfigurationError("请提供团队账号和密码。")
        self._request("POST", "auth/login", data={"username": username.strip(), "password": password})
        session = self._request("GET", "auth/session")
        if not isinstance(session, dict) or session.get("authenticated") is not True \
                or not isinstance(session.get("username"), str) or not session["username"]:
            raise StopSync("AUTH_EXPIRED", "平台未建立有效会话。")
        self.username = session["username"]
        return self.username

    def create(self, metadata: dict[str, Any], key: str) -> dict[str, Any]:
        return self._request("POST", "upload-sessions", json=metadata | {"idempotencyKey": key})

    def get(self, session_id: str) -> dict[str, Any]:
        return self._request("GET", f"upload-sessions/{safe_id(session_id)}")

    def chunk(self, session_id: str, index: int, data: bytes, sha256: str) -> dict[str, Any]:
        return self._request(
            "PUT", f"upload-sessions/{safe_id(session_id)}/chunks/{index}",
            data={"sha256": sha256},
            files={"file": ("chunk.bin", data, "application/octet-stream")},
        )

    def complete(self, session_id: str) -> dict[str, Any]:
        return self._request("POST", f"upload-sessions/{safe_id(session_id)}/complete", json={})

    def logout(self) -> None:
        if self.username:
            try:
                self._request("POST", "auth/logout", json={})
            except (RetryLater, StopSync):
                pass
            self.username = ""
        self.http.cookies.clear()


def safe_id(value: str) -> str:
    if not isinstance(value, str) or not value or len(value) > 80 \
            or any(not (char.isascii() and (char.isalnum() or char in "-_")) for char in value):
        raise StopSync("PROTOCOL", "平台会话ID格式无效。")
    return value

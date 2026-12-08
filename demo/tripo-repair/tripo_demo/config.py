from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit
import json
import os
import re
import tempfile

DEMO = Path(__file__).resolve().parents[1]
PROJECT = DEMO.parent.parent


class DemoError(RuntimeError):
    pass


@dataclass(frozen=True)
class Config:
    api_key: str = field(repr=False)
    base_url: str
    model_url: str = ""
    model_version: str = "v2.0-20260430"
    completion_model_version: str = ""
    input_http_origin: str = ""

    @classmethod
    def load(cls, private=None):
        values = {}
        path = private or DEMO / ".env.local"
        if path.exists():
            for line in path.read_text().splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, value = line.split("=", 1)
                value = value.strip()
                if value.startswith('"'):
                    value = json.loads(value)
                elif value.startswith("'") and value.endswith("'"):
                    value = value[1:-1]
                values[key.strip()] = value
        for key in ("DASHSCOPE_API_KEY", "TRIPO_API_BASE_URL", "TRIPO_MODEL_URL", "TRIPO_MODEL_VERSION",
                    "TRIPO_COMPLETION_MODEL_VERSION"):
            if key in os.environ:
                values[key] = os.environ[key]
        token = values.get("DASHSCOPE_API_KEY", "")
        base = values.get("TRIPO_API_BASE_URL", "").rstrip("/")
        if not token or not base:
            raise DemoError("需要在本机.env.local配置API Key及业务空间API地址")
        url = urlsplit(base)
        if (url.scheme != "https" or not url.hostname or url.username or url.password
                or url.query or url.fragment or url.path != "/api/v1"):
            raise DemoError("业务空间接口必须是HTTPS地址，路径为/api/v1，无账号或查询参数")
        return cls(token, base, values.get("TRIPO_MODEL_URL", ""),
                   values.get("TRIPO_MODEL_VERSION", "v2.0-20260430"),
                   values.get("TRIPO_COMPLETION_MODEL_VERSION", ""))

    def safe_message(self, message):
        text = str(message).replace(self.api_key, "[REDACTED]")
        text = re.sub(r"https?://[^\s\"<>]+", "[URL]", text)
        return text[:500]


def write_json(path, value, private=False):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, name = tempfile.mkstemp(prefix=path.name + ".", suffix=".tmp", dir=path.parent)
    temp = Path(name)
    try:
        with os.fdopen(descriptor, "w") as stream:
            json.dump(value, stream, ensure_ascii=False, indent=2, allow_nan=False)
        temp.chmod(0o600 if private else 0o644)
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)


def read_json(path):
    return json.loads(Path(path).read_text())

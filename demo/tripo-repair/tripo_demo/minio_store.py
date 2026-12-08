"""Only the project's private Tripo input prefix; never change bucket policy."""
from pathlib import Path
from urllib.parse import urlsplit
import hashlib
import os

import boto3
from botocore.config import Config as S3Config

from .config import DEMO, DemoError, read_json, write_json

PREFIX = "tripo-demo/inputs/"


class MinioStore:
    def __init__(self, settings=None):
        path = Path(os.environ.get("TRIPO_S3_CONFIG_FILE", str(DEMO / ".run/minio-credentials.private.json")))
        self.settings = settings if settings is not None else read_json(path)
        endpoint = self.settings.get("S3_ENDPOINT", "")
        parsed = urlsplit(endpoint)
        if (parsed.scheme not in ("https", "http") or not parsed.hostname or parsed.username
                or parsed.password or parsed.query or parsed.fragment or parsed.path not in ("", "/")):
            raise DemoError("MinIO服务地址无效")
        if self.settings.get("S3_BUCKET") != "reform-aifix":
            raise DemoError("仅允许本项目reform-aifix桶")
        if not self.settings.get("S3_ACCESS_KEY") or not self.settings.get("S3_SECRET_KEY"):
            raise DemoError("缺少项目MinIO凭据")
        self.origin = endpoint.rstrip("/")

    @classmethod
    def available(cls):
        try:
            cls()
            return True
        except (OSError, ValueError, DemoError):
            return False

    def upload(self, folder):
        state = read_json(folder / "state.private.json")
        source = folder / "input.glb"
        digest = hashlib.sha256(source.read_bytes()).hexdigest()
        if digest != state["inputSha256"]:
            raise DemoError("输入摘要发生变化，拒绝上传")
        key = PREFIX + folder.name + "/" + digest + ".glb"
        client = boto3.client(
            "s3", endpoint_url=self.origin,
            aws_access_key_id=self.settings["S3_ACCESS_KEY"],
            aws_secret_access_key=self.settings["S3_SECRET_KEY"],
            region_name=self.settings.get("S3_REGION", "us-east-1"),
            config=S3Config(signature_version="s3v4", s3={"addressing_style": "path"},
                            retries={"max_attempts": 2}, connect_timeout=15, read_timeout=60),
        )
        try:
            with source.open("rb") as body:
                client.put_object(Bucket="reform-aifix", Key=key, Body=body,
                                  ContentType="model/gltf-binary",
                                  Metadata={"sha256": digest, "purpose": "tripo-demo-input"})
            url = client.generate_presigned_url(
                "get_object", Params={"Bucket": "reform-aifix", "Key": key}, ExpiresIn=7200)
            write_json(folder / "minio-input.private.json",
                       {"bucket": "reform-aifix", "key": key, "sha256": digest,
                        "expiresSeconds": 7200, "url": url}, private=True)
            return url
        except Exception:
            raise DemoError("云端MinIO上传或签名失败；未提交新的Tripo任务") from None
        finally:
            client.close()

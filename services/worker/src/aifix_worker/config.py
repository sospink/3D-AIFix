from dataclasses import dataclass
import os
from dotenv import load_dotenv


@dataclass(frozen=True)
class Settings:
    api_url: str
    token: str
    worker_id: str
    poll_seconds: float = 2.0

    @classmethod
    def from_env(cls):
        load_dotenv(os.environ.get("AIFIX_ENV_FILE", ".env.local"), override=False)
        token = os.environ.get("WORKER_TOKEN", "")
        if len(token) < 32:
            raise ValueError("Configure WORKER_TOKEN in the private environment file")
        return cls(os.environ.get("WORKER_API_URL", "http://127.0.0.1:8080").rstrip("/"),
                   token, os.environ.get("WORKER_ID", "local-cpu-01"),
                   max(0.5, float(os.environ.get("WORKER_POLL_SECONDS", "2"))))

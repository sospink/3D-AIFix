import httpx
from pathlib import Path
from .config import Settings
from .model_limits import MAX_GENERATED_BYTES, source_byte_limit



class WorkerApi:
    def __init__(self, settings: Settings, transport=None):
        self.settings = settings
        self.http = httpx.Client(base_url=settings.api_url, timeout=8, trust_env=False,
                                 headers={"Authorization": f"Bearer {settings.token}"},
                                 transport=transport)

    def close(self):
        self.http.close()

    def hello(self):
        return {"workerId": self.settings.worker_id,
                "capabilities": ["SYSTEM_PROBE", "ANALYZE_MODEL", "REPAIR_MODEL"]}

    def download_input(self, task, destination: Path):
        with self.http.stream("GET", f"/internal/worker/tasks/{task['id']}/input",
                              headers={"X-Task-Lease": task["leaseToken"]}, timeout=60) as response:
            response.raise_for_status()
            size = 0
            payload = task.get("payload", {})
            limit = MAX_GENERATED_BYTES if payload.get("generatedInput") is True else source_byte_limit(payload.get("inputFormat", ""))
            with destination.open("wb") as output:
                for data in response.iter_bytes():
                    size += len(data)
                    if size > limit:
                        raise ValueError("INPUT_TOO_LARGE")
                    output.write(data)
            if not size:
                raise ValueError("EMPTY_INPUT")

    def upload_artifact(self, task, role: str, file: Path):
        with file.open("rb") as stream:
            response = self.http.post(
                f"/internal/worker/tasks/{task['id']}/artifacts",
                data={"leaseToken": task["leaseToken"], "role": role},
                files={"file": (file.name, stream, "application/octet-stream")}, timeout=60,
            )
        response.raise_for_status()
        return response.json()["data"]["fileId"]

    def seen(self):
        self._post("/internal/worker/heartbeat", self.hello())

    def claim(self):
        response = self.http.post("/internal/worker/tasks/claim", json=self.hello())
        response.raise_for_status()
        return None if response.status_code == 204 else response.json()["data"]

    def heartbeat(self, task):
        self._post(f"/internal/worker/tasks/{task['id']}/heartbeat",
                   {"leaseToken": task["leaseToken"]})

    def repair_progress(self, task, stage: str, repaired: int):
        response = self.http.post(
            f"/internal/worker/tasks/{task['id']}/progress",
            json={"leaseToken": task["leaseToken"], "stage": stage, "repairedLoops": repaired},
            timeout=.65,
        )
        response.raise_for_status()

    def complete(self, task, result):
        self._post(f"/internal/worker/tasks/{task['id']}/complete",
                   {"leaseToken": task["leaseToken"], "result": result})

    def fail(self, task, code):
        self._post(f"/internal/worker/tasks/{task['id']}/fail",
                   {"leaseToken": task["leaseToken"], "errorCode": code})

    def _post(self, path, body):
        response = self.http.post(path, json=body)
        response.raise_for_status()
        return response

import httpx
from .config import Settings


class WorkerApi:
    def __init__(self, settings: Settings, transport=None):
        self.settings = settings
        self.http = httpx.Client(base_url=settings.api_url, timeout=8, trust_env=False,
                                 headers={"Authorization": f"Bearer {settings.token}"},
                                 transport=transport)

    def close(self):
        self.http.close()

    def hello(self):
        return {"workerId": self.settings.worker_id, "capabilities": ["SYSTEM_PROBE"]}

    def seen(self):
        self._post("/internal/worker/heartbeat", self.hello())

    def claim(self):
        response = self.http.post("/internal/worker/tasks/claim", json=self.hello())
        response.raise_for_status()
        return None if response.status_code == 204 else response.json()["data"]

    def heartbeat(self, task):
        self._post(f"/internal/worker/tasks/{task['id']}/heartbeat",
                   {"leaseToken": task["leaseToken"]})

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

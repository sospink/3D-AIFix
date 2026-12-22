"""Side channel for one repair attempt. A lost progress update never changes its result."""
from pathlib import Path

import httpx


class ProgressRelay:
    def __init__(self, api, task, folder: Path):
        self.task = task
        payload = task["payload"]
        self.enabled = (task["type"] == "REPAIR_MODEL"
                        and payload.get("strategy") == "multi_boundary_patch_v1"
                        and hasattr(api, "repair_progress"))
        self.api = api
        self.file = folder / "repair.progress"
        self.last = None

    def send(self, stage: str, repaired: int):
        if not self.enabled or self.last == (stage, repaired):
            return
        try:
            self.api.repair_progress(self.task, stage, repaired)
            self.last = (stage, repaired)
        except httpx.HTTPError:
            # Old server or connection issue: normal heartbeat / publication still own the lease.
            self.enabled = False

    def read(self):
        if not self.enabled:
            return
        try:
            with self.file.open("r", encoding="ascii") as stream:
                stage, count = stream.read(48).split()
            if stage in ("PATCHING", "CHECKING", "EXPORTING", "VERIFYING"):
                self.send(stage, int(count))
        except (OSError, ValueError):
            return


def progress_writer(path: Path):
    """The isolated solver never receives credentials or network access from this channel."""
    def report(stage: str, count: int):
        try:
            tmp = path.with_suffix(".next")
            tmp.write_text(f"{stage} {count}", encoding="ascii")
            tmp.replace(path)
        except OSError:
            pass
    return report

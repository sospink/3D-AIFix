from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from .config import read_json


class FixtureHost(BaseHTTPRequestHandler):
    """Only the damaged synthetic input is exposed; never the viewer or run directory."""

    def __init__(self, *args, run, **kwargs):
        self.run = Path(run).resolve()
        self.expected = "/input/" + read_json(self.run / "state.private.json")["inputSha256"] + "/damaged.glb"
        super().__init__(*args, **kwargs)

    def do_HEAD(self):
        self.send_file(False)

    def do_GET(self):
        self.send_file(True)

    def send_file(self, body):
        if urlsplit(self.path).path != self.expected:
            self.send_error(404)
            return
        data = (self.run / "input.glb").read_bytes()
        start, end, status = 0, len(data) - 1, 200
        value = self.headers.get("Range")
        if value:
            import re
            match = re.fullmatch(r"bytes=(\d+)-(\d*)", value)
            if not match:
                self.send_error(416)
                return
            start, end = int(match[1]), int(match[2]) if match[2] else end
            if start > end or end >= len(data):
                self.send_error(416)
                return
            status = 206
        self.send_response(status)
        self.send_header("Content-Type", "model/gltf-binary")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{len(data)}")
        self.end_headers()
        if body:
            self.wfile.write(data[start:end + 1])

    def log_message(self, *_):
        pass


def serve_input(folder, port):
    server = ThreadingHTTPServer(("127.0.0.1", port), partial(FixtureHost, run=folder))
    print("只开放损坏合成输入；其他路径均404。", flush=True)
    server.serve_forever()

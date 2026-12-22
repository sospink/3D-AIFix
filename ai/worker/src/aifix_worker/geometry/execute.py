"""Single bounded geometry invocation. The parent owns all HTTP and credentials."""
import json
from pathlib import Path
import resource
import sys
from .pipeline import analyze_file, repair_file
from .execution_receipt import write_execution_receipt


def main():
    # Protect the host from a pathological triangulation or exporter.
    resource.setrlimit(resource.RLIMIT_CPU, (360, 375))
    resource.setrlimit(resource.RLIMIT_FSIZE, (256 * 1024 * 1024, 256 * 1024 * 1024))
    encoded = sys.stdin.buffer.read(2 * 1024 * 1024 + 1)
    if len(encoded) > 2 * 1024 * 1024:
        raise ValueError("GEOMETRY_REQUEST_TOO_LARGE")
    request = json.loads(encoded)
    raw = Path(request["input"]).read_bytes()
    output = Path(request["output"])
    payload = request["payload"]
    if request["type"] == "ANALYZE_MODEL":
        result = analyze_file(raw, payload, output)
    else:
        from .progress import progress_writer
        report = progress_writer(Path("repair.progress")) if request.get("reportProgress") else None
        result = repair_file(raw, payload, output, progress=report)
        write_execution_receipt(payload, result)
    print(json.dumps({"result": result.result,
                      "files": {role: str(file) for role, file in result.files.items()}}))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Do not leak raw mesh contents, file paths or provider diagnostics.
        code = str(error)
        if not code.isascii() or not code.replace("_", "").isalnum() or len(code) > 80:
            code = "GEOMETRY_PROCESSING_FAILED"
        print(json.dumps({"errorCode": code}))
        raise SystemExit(1) from None

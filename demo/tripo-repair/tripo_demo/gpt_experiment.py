"""Explicit GPT algorithm-synthesis experiment; generated programs run only in Docker.

The production Harness remains a planner. No hidden reference is sent to GPT or
mounted inside the generated-code sandbox. One model request per experiment arm.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import zipfile

import httpx
import numpy as np

from .config import DEMO, PROJECT, DemoError, read_json, write_json

sys.path.insert(0, str(PROJECT / "scripts"))
sys.path.insert(0, str(PROJECT / "services/worker/src"))
from dev import environment  # noqa: E402
from aifix_worker.geometry.mesh_core import Mesh, boundary_loops, topology  # noqa: E402
from aifix_worker.geometry.pipeline import load_mesh  # noqa: E402

SYSTEM = """You are a 3D mesh-repair algorithm engineer. This is an isolated experiment
explicitly authorized by the operator, NOT the production planning-only Harness.
Develop a Python algorithm for the supplied damaged Y-up hollow object in millimetres.
Infer hidden surfaces only from observed geometry. Never read other models, a generator,
ground-truth files or network resources. Preserve the mouth/cavity and every original
vertex and face (same ordering), append patches only. Report uncertainty honestly.
Available: Python 3.12, numpy, scipy, trimesh, triangle; CPU only, 1 GiB RAM, 120 seconds.
Input program contract:
  from mesh_task import load_input, save_candidate
  V, F, loops = load_input()
V is float64 Nx3 mm; F int64 Mx3; loops are directed existing open boundaries.
The observed outer boundary direction must be reversed by its patch. The object has
two side-wall defect loops; both must be repaired without bridging the hollow interior.
Your program has full observed arrays at runtime, not just the numeric samples below.
Save via save_candidate(new_vertices, new_faces, report_dict).
No training/GPU is required or available. You may implement inference, fitting and
constrained triangulation from observed data. Runtime output limit: 200000 vertices,
400000 faces. Reject unsuitable assumptions explicitly instead of making fake success.
Return ONE JSON object with exactly algorithm, assumptions, python fields.
python must be a complete executable Python script, no Markdown fences."""

STATUE_SYSTEM = """You are a 3D mesh-reconstruction algorithm engineer in an explicitly
authorized isolated research experiment. The input is a damaged scanned figurine mesh.
One entire distal part was removed; a flat cap is not an adequate reconstruction.
Only use the damaged mesh and the declared experimental local-counterpart hypothesis.
No source complete model, missing-side truth, generator, other files or network exist
inside the runtime. Preserve all original vertices and faces exactly, append only.
You may reflect a locally corresponding observed part, cut its collar, align/deform
only the copied geometry, and stitch to the actual cut boundary. Do not assert global
bilateral symmetry or hide anatomical asymmetry. Reject unsuitable fits honestly.
Available Python3.12/numpy/scipy/trimesh/triangle, 1 CPU, 1GiB RAM, 120 seconds.
Runtime interface: from mesh_task import load_input, save_candidate
V,F,loops=load_input() gives full observed float64 mm vertices, int64 triangles and
directed open loops, in the same ordering as numeric evidence. Save via
save_candidate(new_vertices,new_faces,report_dict). All existing vertices/faces must
be exact prefixes, and new faces must connect to them with consistent winding.
Maximum output 200000 vertices/400000 faces. Existing aifix_worker/tripo_demo modules
are unavailable: if using supplied source, adapt it into a complete standalone script.
Do not read from /output or /input except through load_input; output through save_candidate.
No shell, credentials, training, GPU or subprocess calls. Include measured collar fit,
topology and uncertainty in report; hidden-shape accuracy has no truth.
Return exactly one JSON object with algorithm, assumptions, python fields.
python is a complete executable script, without Markdown fences."""


def run(source: Path, folder: Path, arm: str, feedback_folder: Path | None = None,
        task_spec: dict | None = None):
    folder.mkdir(parents=True, exist_ok=True)
    state_path = folder / "state.private.json"
    state = read_json(state_path) if state_path.exists() else {}
    raw = source.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    spec_digest = hashlib.sha256(json.dumps(task_spec, sort_keys=True).encode()).hexdigest() if task_spec else None
    if state and (state.get("inputSha256") != digest or state.get("arm") != arm):
        raise DemoError("实验条件已改变，不能复用已有请求")
    if state and state.get("taskSpecSha256") != spec_digest:
        raise DemoError("实验任务声明已改变，不复用或重发已有请求")
    if task_spec and (set(task_spec) != {"kind", "task", "confirmedPriors", "allowedBoundaryIds"}
                      or task_spec["kind"] != "LOCAL_COUNTERPART_SCULPTURE"):
        raise DemoError("不支持的隔离实验任务声明")
    mesh, _ = load_mesh(raw, "glb", "m", "Y")
    loops = boundary_loops(mesh)
    input_dir, code_dir, out_dir = (folder / name for name in ("input", "code", "output"))
    for path in (input_dir, code_dir, out_dir):
        path.mkdir(exist_ok=True)
    np.savez(input_dir / "mesh.npz", vertices=mesh.vertices, faces=mesh.faces,
             **{f"loop_{i}": loop for i, loop in enumerate(loops)})
    shutil.copyfile(DEMO / "sandbox/mesh_task.py", code_dir / "mesh_task.py")
    env = environment()
    key, base = env.get("AI_PROXY_API_KEY", ""), env.get("AI_PROXY_BASE_URL", "").rstrip("/")
    model = env.get("AI_PROXY_MODEL", "gpt-6.1-sol")
    if not key or not base:
        raise DemoError("缺少现有GPT代理配置")
    safe = lambda value: str(value).replace(key, "[REDACTED]")[:600]
    sample_ids = np.linspace(0, len(mesh.vertices) - 1, 1400, dtype=int)
    evidence = {
        "inputSha256": digest, "boundsMm": [mesh.vertices.min(axis=0).tolist(),
                                           mesh.vertices.max(axis=0).tolist()],
        "vertexCount": len(mesh.vertices), "faceCount": len(mesh.faces),
        "observedSamplesMm": np.round(mesh.vertices[sample_ids], 6).tolist(),
        "defectBoundariesMm": [np.round(mesh.vertices[loop], 6).tolist() for loop in loops],
        "task": "Repair both side-wall defects using data-derived structure, keep functional mouth and cavity.",
    }
    if task_spec:
        evidence.update(task=task_spec["task"], experimentalPriors=task_spec["confirmedPriors"],
                        allowedBoundaryIds=task_spec["allowedBoundaryIds"],
                        semanticScope="LOCAL_COUNTERPART_RECONSTRUCTION_HYPOTHESIS_NOT_TRUE_ANATOMY")
    if arm == "gpt_plus_algorithm":
        # The algorithm is visible, but no ground truth, evaluation or generator is.
        evidence["existing_algorithm_source"] = (
            PROJECT / ("services/worker/src/aifix_worker/geometry/local_symmetry.py" if task_spec
                       else "services/worker/src/aifix_worker/geometry/radial.py")).read_text()
        evidence["instruction"] = ("Review this observed-only algorithm and produce a standalone "
                                    "version using mesh_task. Improve robustness if justified. "
                                    "The host tripo_demo/aifix_worker modules are not part of your API.")
    if feedback_folder is not None:
        previous = read_json(feedback_folder / "state.private.json")
        if (previous.get("inputSha256") != digest or previous.get("arm") != arm
                or previous.get("taskSpecSha256") != spec_digest):
            raise DemoError("反馈必须来自同源独立GPT实验")
        evidence["previous_own_program"] = (feedback_folder / "code/generated.py").read_text()
        evidence["observed_only_execution_feedback"] = read_json(
            feedback_folder / "output/algorithm-report.json")
        evidence["feedback_instruction"] = (
            "Your earlier program rejected all counterparts using only observed data. "
            "Read that exact rejection and improve the algorithm, not its verdict. "
            "A derived counterpart may have one primary cut and a very small secondary "
            "planar cut; you may explicitly close a minor artificial cut on the COPY "
            "only if its size is bounded relative to the primary socket. Never close "
            "any original boundary except the approved target. A successful candidate "
            "must add a complete 3D part and survive independent topology/export checks. "
            "Use actual observed tangents and check copied-patch intersections; a "
            "topologically closed but intersecting or badly joined mesh is not accepted. "
            "The updated supplied baseline includes Hermite collars and measurable "
            "constraints. Do not read a hidden reference or claim unknown true shape."
            if task_spec else
            "Your previous program rejected its own withheld-observation test. Improve the "
            "inference/model selection using the actual observed arrays; do not merely raise "
            "the rejection threshold or skip validation. You have no hidden reference. "
            "Do not assume a dense unrestricted Fourier basis is identifiable in missing sectors; "
            "inspect observable structure, regularity and conditioning before extrapolation.")
        state["feedbackSource"] = str(feedback_folder.name)
    request_body = {"model": model, "messages": [{"role": "system", "content": STATUE_SYSTEM if task_spec else SYSTEM},
                     {"role": "user", "content": json.dumps(evidence, ensure_ascii=False)}],
                    "max_tokens": 12000}
    image = subprocess.run(["docker", "image", "inspect", "reform-gpt-repair-sandbox:20261207"],
                           capture_output=True, timeout=15)
    if image.returncode:
        raise DemoError("实验沙箱镜像尚未构建；未发送新的GPT请求")
    if not state.get("responseReceived"):
        if state.get("requestIssued"):
            raise DemoError("上次GPT请求结果未确认，不自动重复请求")
        state.update(arm=arm, inputSha256=digest, model=model, requestIssued=True,
                     taskSpecSha256=spec_digest,
                     requestedAt=datetime.now(timezone.utc).isoformat(),
                     groundTruthSent=False, generatedCodeExecution="DOCKER_NETWORK_NONE")
        write_json(state_path, state, private=True)
        write_json(folder / "request.private.json", request_body, private=True)
        try:
            with httpx.Client(timeout=600, trust_env=False) as client:
                response = client.post(base + "/chat/completions", json=request_body,
                                       headers={"Authorization": "Bearer " + key})
                response.raise_for_status()
                body = response.json()
            content = body["choices"][0]["message"]["content"]
            write_json(folder / "response.private.json", body, private=True)
            state.update(responseReceived=True, usage=body.get("usage"))
            write_json(state_path, state, private=True)
            proposal = json.loads(content)
            if (set(proposal) != {"algorithm", "assumptions", "python"}
                    or not isinstance(proposal["python"], str) or len(proposal["python"]) > 100_000):
                raise DemoError("GPT返回不符合算法实验契约")
            write_json(folder / "proposal.json", proposal)
            # This is model output, stored as experimental data, never production source.
            (code_dir / "generated.py").write_text(proposal["python"])
            (code_dir / "generated.py").chmod(0o600)
        except Exception as error:
            state["error"] = safe(error)
            write_json(state_path, state, private=True)
            raise DemoError("GPT实验请求/解析未成功，已保留原记录：" + type(error).__name__) from None
    if not (code_dir / "generated.py").exists():
        raise DemoError("已有响应缺少可执行脚本；需检查原响应，不重复模型请求")
    container = "reform-gpt-repair-" + hashlib.sha256(str(folder).encode()).hexdigest()[:12]
    command = [
        "docker", "run", "--rm", "--pull=never", "--name", container, "--network", "none", "--read-only",
        "--memory", "1g", "--memory-swap", "1g", "--cpus", "1", "--pids-limit", "64",
        "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--user", f"{os.getuid()}:{os.getgid()}",
        "--tmpfs", "/tmp:rw,noexec,nosuid,size=128m",
        "--mount", f"type=bind,src={input_dir.resolve()},dst=/input,readonly",
        "--mount", f"type=bind,src={code_dir.resolve()},dst=/trial,readonly",
        "--mount", f"type=bind,src={out_dir.resolve()},dst=/output",
        "-e", "OPENBLAS_NUM_THREADS=1", "-e", "OMP_NUM_THREADS=1",
        "-e", "PYTHONDONTWRITEBYTECODE=1",
        "reform-gpt-repair-sandbox:20261207", "/trial/generated.py",
    ]
    try:
        completed = subprocess.run(command, capture_output=True, timeout=120)
        (folder / "sandbox.stdout.log").write_bytes(completed.stdout[:200_000])
        (folder / "sandbox.stderr.log").write_bytes(completed.stderr[:200_000])
        state["sandboxExitCode"] = completed.returncode
        if completed.returncode:
            raise DemoError("GPT生成程序执行失败，原始错误已保留")
    except subprocess.TimeoutExpired:
        subprocess.run(["docker", "kill", container], capture_output=True, timeout=10)
        state["status"] = "TIMEOUT"
        write_json(state_path, state, private=True)
        raise DemoError("GPT程序超过120秒，已终止") from None
    finally:
        write_json(state_path, state, private=True)
    artifact = out_dir / "candidate.npz"
    if not artifact.is_file() or artifact.stat().st_size > 32 * 1024**2:
        raise DemoError("GPT没有输出预算内候选")
    with zipfile.ZipFile(artifact) as archive:
        if (set(archive.namelist()) != {"vertices.npy", "faces.npy"}
                or sum(item.file_size for item in archive.infolist()) > 48 * 1024**2):
            raise DemoError("GPT产物解压预算或成员不符合契约")
    with np.load(artifact, allow_pickle=False) as data:
        candidate = Mesh(data["vertices"].copy(), data["faces"].copy())
    if (candidate.vertices.ndim != 2 or candidate.vertices.shape[1] != 3
            or len(candidate.vertices) > 200_000 or not np.isfinite(candidate.vertices).all()
            or candidate.faces.ndim != 2 or candidate.faces.shape[1] != 3
            or len(candidate.faces) > 400_000
            or not np.issubdtype(candidate.faces.dtype, np.integer)
            or np.any(candidate.faces < 0) or np.any(candidate.faces >= len(candidate.vertices))):
        raise DemoError("GPT产物几何字段无效")
    prefix = (np.array_equal(candidate.vertices[:len(mesh.vertices)], mesh.vertices)
              and np.array_equal(candidate.faces[:len(mesh.faces)], mesh.faces))
    stats = topology(candidate)
    initial = topology(mesh)
    passed = (prefix and len(candidate.faces) > len(mesh.faces)
              and stats["boundary_edges"] < initial["boundary_edges"]
              and stats["nonmanifold_edges"] <= initial["nonmanifold_edges"]
              and stats["degenerate_faces"] <= initial["degenerate_faces"]
              and stats["consistent_winding"])
    state.update(status="CANDIDATE" if passed else "REJECTED",
                 preservedObservedGeometry=prefix, topology=stats,
                 generatedCodeSha256=hashlib.sha256((code_dir / "generated.py").read_bytes()).hexdigest())
    candidate.write_glb(out_dir / "gpt-candidate.glb", patch_face_start=len(mesh.faces))
    roundtrip, _ = load_mesh((out_dir / "gpt-candidate.glb").read_bytes(), "glb", "m", "Y")
    state["exportedTopology"] = topology(roundtrip)
    exported = state["exportedTopology"]
    if (exported["nonmanifold_edges"] > initial["nonmanifold_edges"]
            or exported["degenerate_faces"] > initial["degenerate_faces"]
            or not exported["consistent_winding"]
            or exported["boundary_edges"] >= initial["boundary_edges"]):
        state["status"] = "REJECTED"
    state["candidateSha256"] = hashlib.sha256((out_dir / "gpt-candidate.glb").read_bytes()).hexdigest()
    write_json(state_path, state, private=True)
    write_json(folder / "report.json", state)
    print({"arm": arm, "status": state["status"], "topology": stats,
           "exportedTopology": state["exportedTopology"]}, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--arm", choices=("gpt_independent", "gpt_plus_algorithm"), required=True)
    parser.add_argument("--feedback", type=Path)
    parser.add_argument("--task-spec", type=Path, help="Explicit local-counterpart sculpture research declaration")
    args = parser.parse_args()
    run(args.input, args.output, args.arm, args.feedback,
        read_json(args.task_spec) if args.task_spec else None)

"""Exercise the explicit paired-input path without importing customer files."""

import hashlib
import json
import threading

import numpy as np
import pytest

from aifix_worker.geometry.job import GeometryFailure, execute_task
from aifix_worker.geometry.mesh_core import Mesh
from aifix_worker.geometry.pipeline import analyze_file
from aifix_worker.geometry.preset_assembly import MESH_1221


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


@pytest.fixture
def small_pair(tmp_path, monkeypatch):
    vertices = np.array([[0., 0., 0.], [20., 0., 0.], [0., 20., 0.], [0., 0., 20.]])
    faces = np.array([[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]])
    torso = tmp_path / "body.glb"
    assembly = tmp_path / "working.glb"
    Mesh(vertices, faces[:2]).write_glb(torso, geometry_only=True)
    Mesh(vertices, faces[:3]).write_glb(assembly, geometry_only=True)
    raw = torso.read_bytes()
    monkeypatch.setitem(MESH_1221, "torsoSha256", sha(raw))
    monkeypatch.setitem(MESH_1221, "assemblySha256", sha(assembly.read_bytes()))
    monkeypatch.setenv("AIFIX_PRESET_MODE", "true")
    monkeypatch.setenv("AIFIX_PRESET_ASSEMBLY_PATH", str(assembly))
    return raw, assembly, {
        "assetVersionId": "isolated", "inputFormat": "glb", "units": "m", "upAxis": "Y",
        "presetAssembly": MESH_1221.copy(),
    }


@pytest.mark.parametrize("reference", [{"builtinReference": True}, {"fragmentAssetId": "arm"}])
def test_reference_measures_working_input_without_replacing_source(tmp_path, small_pair, reference):
    raw, assembly, payload = small_pair
    response = analyze_file(raw, payload | reference, tmp_path / "pair")
    analysis = response.result["analysis"]
    assert analysis == json.loads(response.files["report"].read_text())
    assert analysis["source"]["sha256"] == sha(raw)
    assert analysis["presetAssembly"]["assemblySha256"] == sha(assembly.read_bytes())
    assert analysis["faceCount"] == 3 and analysis["boundaryEdgeCount"] == 3
    assert analysis["assetVersionId"] == payload["assetVersionId"]
    payload.pop("presetAssembly")
    single = analyze_file(raw, payload, tmp_path / "original").result["analysis"]
    assert "presetAssembly" not in single
    assert single["faceCount"] == 2 and single["boundaryEdgeCount"] == 4


@pytest.mark.parametrize("reference", [
    {"builtinReference": True, "fragmentAssetId": "other"},
    {"builtinReference": True, "fragmentAssetId": None},
    {"builtinReference": "true"}, {"builtinReference": 1}, {"builtinReference": False},
])
def test_invalid_or_ambiguous_reference_does_not_generate_geometry(tmp_path, small_pair, reference):
    raw, _, payload = small_pair
    with pytest.raises(ValueError, match="PRESET_ASSEMBLY_INPUT_MISMATCH"):
        analyze_file(raw, payload | reference, tmp_path / "artifacts")
    assert not (tmp_path / "artifacts").exists()


@pytest.mark.parametrize("field", ["torsoSha256", "fragmentSha256", "assemblySha256", "file"])
def test_unmatched_or_extra_task_metadata_never_publishes_an_artifact(tmp_path, small_pair, field):
    raw, _, payload = small_pair
    payload["presetAssembly"][field] = "0" * 64
    with pytest.raises(ValueError, match="PRESET_ASSEMBLY_INPUT_MISMATCH"):
        analyze_file(raw, payload, tmp_path / "artifacts")
    assert not (tmp_path / "artifacts").exists()


def test_worker_validates_input_and_local_file_independently(tmp_path, small_pair, monkeypatch):
    raw, assembly, payload = small_pair
    payload["builtinReference"] = True
    out = tmp_path / "artifacts"
    with pytest.raises(ValueError, match="PRESET_ASSEMBLY_INPUT_MISMATCH"):
        analyze_file(assembly.read_bytes(), payload, out)
    with pytest.raises(ValueError, match="PRESET_ASSEMBLY_INPUT_MISMATCH"):
        analyze_file(raw, payload | {"preprocessing": {}}, out)
    assembly.write_bytes(raw)
    with pytest.raises(ValueError, match="PRESET_ASSEMBLY_HASH_MISMATCH"):
        analyze_file(raw, payload, out)
    assembly.unlink()
    with pytest.raises(ValueError, match="PRESET_ASSEMBLY_UNAVAILABLE"):
        analyze_file(raw, payload, out)
    monkeypatch.delenv("AIFIX_PRESET_MODE")
    with pytest.raises(ValueError, match="PRESET_ASSEMBLY_DISABLED"):
        analyze_file(raw, payload, out)
    assert not out.exists()


def test_lease_runner_never_applies_preset_to_a_repair_or_live_task(small_pair, monkeypatch):
    raw, _, payload = small_pair

    class Lease:
        def download_input(self, task, destination):
            destination.write_bytes(raw)

    with pytest.raises(GeometryFailure, match="PRESET_ASSEMBLY_INPUT_MISMATCH"):
        execute_task(Lease(), {"type": "ANALYZE_MODEL", "payload": {"builtinReference": True}},
                     threading.Event())
    with pytest.raises(GeometryFailure, match="PRESET_ASSEMBLY_DISABLED"):
        execute_task(Lease(), {"type": "REPAIR_MODEL", "payload": payload}, threading.Event())
    monkeypatch.setenv("AIFIX_PRESET_MODE", "false")
    with pytest.raises(GeometryFailure, match="PRESET_ASSEMBLY_DISABLED"):
        execute_task(Lease(), {"type": "ANALYZE_MODEL", "payload": payload}, threading.Event())

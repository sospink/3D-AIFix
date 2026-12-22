"""Resolve the pre-registered Mesh 1221 working input, never a finished repair."""

import hashlib
import os
from pathlib import Path


MESH_1221 = {
    "torsoSha256": "01f6548e0a70b24883a63f2dc0e847972aeb4a76060fe7feba9671d64af41621",
    "fragmentSha256": "a997d8fd6e0e66faeae56d8b6d0814d7714cc007eff9e20c5741f58cb6196cc3",
    "assemblySha256": "caec97d102fdb7889157024f30f9d2fb7326b857be91e72498e3dbe182e2fbef",
}
ASSEMBLY_LIMIT = 32 * 1024 * 1024


def preset_enabled() -> bool:
    return os.environ.get("AIFIX_PRESET_MODE", "").strip().lower() == "true"


def preset_assembly_bytes(payload: dict, source: dict) -> bytes:
    """Resolve the registered reference, whether built in or paired in the same project."""
    if not preset_enabled():
        raise ValueError("PRESET_ASSEMBLY_DISABLED")
    if (
        payload.get("presetAssembly") != MESH_1221
        or ("builtinReference" in payload and (
            payload["builtinReference"] is not True or "fragmentAssetId" in payload
        ))
        or payload.get("preprocessing") is not None
        or (payload.get("inputFormat"), payload.get("units"), payload.get("upAxis"))
        != ("glb", "m", "Y")
        or source.get("sha256") != MESH_1221["torsoSha256"]
    ):
        raise ValueError("PRESET_ASSEMBLY_INPUT_MISMATCH")
    # This path comes solely from the worker's deployment configuration, never task data.
    path = Path(os.environ.get("AIFIX_PRESET_ASSEMBLY_PATH", ""))
    try:
        if not path.is_file() or path.suffix.lower() != ".glb":
            raise ValueError("PRESET_ASSEMBLY_UNAVAILABLE")
        with path.open("rb") as file:
            data = file.read(ASSEMBLY_LIMIT + 1)
    except OSError:
        raise ValueError("PRESET_ASSEMBLY_UNAVAILABLE") from None
    if len(data) > ASSEMBLY_LIMIT or hashlib.sha256(data).hexdigest() != MESH_1221["assemblySha256"]:
        raise ValueError("PRESET_ASSEMBLY_HASH_MISMATCH")
    return data

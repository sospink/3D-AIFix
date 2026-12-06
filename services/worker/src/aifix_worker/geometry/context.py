"""Enforce frozen human boundary intent without changing any mesh coordinates."""


def validate_repair_selection(payload: dict, analysis: dict) -> None:
    context = payload.get("selectionContext")
    if context is None or context == {}:
        return  # Backward-compatible jobs created before saved contexts existed.
    if not isinstance(context, dict):
        raise ValueError("INVALID_REPAIR_SELECTION_CONTEXT")
    if set(context) - {
        "assetVersionId", "revision", "selections", "preserveObservedGeometry",
        "protectionNote", "source",
    }:
        raise ValueError("INVALID_REPAIR_SELECTION_CONTEXT")
    if context.get("assetVersionId") != payload["assetVersionId"]:
        raise ValueError("REPAIR_SELECTION_VERSION_MISMATCH")
    if context.get("preserveObservedGeometry") is not True or context.get("source") != "USER_PROVIDED":
        raise ValueError("OBSERVED_GEOMETRY_PRESERVATION_REQUIRED")
    revision = context.get("revision")
    if type(revision) is not int or revision < 0:
        raise ValueError("INVALID_REPAIR_CONTEXT_REVISION")
    if "contextRevision" in payload and (
        type(payload["contextRevision"]) is not int or payload["contextRevision"] != revision
    ):
        raise ValueError("REPAIR_CONTEXT_REVISION_MISMATCH")
    protection = context.get("protectionNote", "")
    if not isinstance(protection, str) or len(protection) > 2000:
        raise ValueError("INVALID_REPAIR_PROTECTION_NOTE")
    selections = context.get("selections", [])
    if not isinstance(selections, list) or len(selections) > 20:
        raise ValueError("INVALID_REPAIR_SELECTIONS")
    boundary_ids = {loop["id"] for loop in analysis["boundaryLoops"]}
    selected, repair_ids = set(), set()
    for item in selections:
        if not isinstance(item, dict) or set(item) - {"boundaryLoopId", "role", "name", "note"}:
            raise ValueError("INVALID_REPAIR_SELECTION")
        boundary_id = item.get("boundaryLoopId")
        if not isinstance(boundary_id, str) or boundary_id not in boundary_ids:
            raise ValueError("REPAIR_SELECTION_BOUNDARY_NOT_FOUND")
        if boundary_id in selected:
            raise ValueError("DUPLICATE_REPAIR_SELECTION")
        selected.add(boundary_id)
        if item.get("role") not in ("REPAIR", "OPENING"):
            raise ValueError("INVALID_REPAIR_SELECTION_ROLE")
        for field, limit in (("name", 80), ("note", 1000)):
            if not isinstance(item.get(field, ""), str) or len(item.get(field, "")) > limit:
                raise ValueError("INVALID_REPAIR_SELECTION_TEXT")
        if item["role"] == "REPAIR":
            repair_ids.add(boundary_id)
    if selections:
        params = payload.get("parameters") or {}
        target = params.get("boundaryLoopId") if isinstance(params, dict) else None
        if target is None and len(boundary_ids) == 1:
            target = next(iter(boundary_ids))
        if target not in repair_ids:
            raise ValueError("TARGET_NOT_SAVED_REPAIR_BOUNDARY")

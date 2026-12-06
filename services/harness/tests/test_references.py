import copy
import json

import pytest

from aifix_harness.contracts import (
    PlanInput, compact_context, enforce_context_constraints, reference_consistency,
)


def reference(kind="NOTE", reference_id="ref-1"):
    return {
        "id": reference_id, "assetVersionId": "v1", "kind": kind,
        "title": "人工参考资料", "description": "人员填写的说明，不是图像识别结果",
        "dimensions": [], "source": "USER_PROVIDED", "visualAnalysisPerformed": False,
        "createdAt": "2026-12-06T01:00:00Z", "createdBy": "operator",
    }


def payload():
    return {
        "projectId": "p1", "assetVersionId": "v1", "goal": "修复B001，保留功能开口B002",
        "evidenceSource": "MESH_ANALYSIS", "contextRevision": 3,
        "analysis": {
            "kind": "MESH_ANALYSIS", "assetVersionId": "v1",
            "boundaryLoops": [{"id": "B001"}, {"id": "B002"}],
        },
        "selectionContext": {
            "assetVersionId": "v1", "revision": 3,
            "selections": [
                {"boundaryLoopId": "B001", "role": "REPAIR", "name": "缺口", "note": ""},
                {"boundaryLoopId": "B002", "role": "OPENING", "name": "功能开口", "note": "保留"},
            ],
            "preserveObservedGeometry": True, "protectionNote": "保留全部观测几何",
            "source": "USER_PROVIDED",
        },
        "references": [reference()],
    }


def executable(target="B001"):
    return {
        "assetVersionId": "v1", "strategy": "planar_patch_v1",
        "parameters": {"boundaryLoopId": target}, "candidateCount": 1,
        "requiresHumanConfirmation": True, "usesGPU": False,
        "rationale": "仍待批准的模型建议", "assumptions": ["边界前提需人工确认"],
    }


def image_reference():
    item = reference("IMAGE")
    item["file"] = {
        "id": "file-1", "name": "reference.png", "format": "png", "mimeType": "image/png",
        "byteSize": 120, "sha256": "a" * 64, "width": 640, "height": 480,
    }
    return item


def test_saved_reference_snapshot_reaches_compact_context_without_image_bytes_or_urls():
    data = payload()
    data["references"] = [image_reference(), reference(reference_id="note-2")]
    context = compact_context(PlanInput.model_validate(data))
    assert context["selectionContext"]["revision"] == 3
    assert context["selectionContext"]["selections"][1]["role"] == "OPENING"
    assert context["references"][0]["file"]["sha256"] == "a" * 64
    assert context["references"][0]["assetVersionId"] == "v1"
    assert context["references"][0]["evidenceSource"] == "USER_PROVIDED_REFERENCE"
    assert all(item["visualAnalysisPerformed"] is False for item in context["references"])
    assert "contentUrl" not in json.dumps(context)
    assert "data:image" not in json.dumps(context)
    assert context["analysis"] == data["analysis"] | {"totalBoundaryLoops": 2}


@pytest.mark.parametrize("mutation", [
    lambda p: p["selectionContext"].update(assetVersionId="wrong"),
    lambda p: p.update(contextRevision=2),
    lambda p: p["selectionContext"]["selections"].append(
        {"boundaryLoopId": "B999", "role": "REPAIR"}),
    lambda p: p["selectionContext"]["selections"].append(
        {"boundaryLoopId": "B001", "role": "OPENING"}),
    lambda p: p["selectionContext"].update(preserveObservedGeometry=False),
    lambda p: p["selectionContext"].update(preserveObservedGeometry=1),
    lambda p: p["references"][0].update(assetVersionId="wrong"),
    lambda p: p["references"][0].update(visualAnalysisPerformed=True),
    lambda p: p["references"][0].update(visualAnalysisPerformed=0),
    lambda p: p["references"][0].update(description=" "),
    lambda p: p["references"][0].update(title=" "),
    lambda p: p["references"].append(copy.deepcopy(p["references"][0])),
    lambda p: p["references"].extend(
        reference(reference_id="ref-" + str(i)) for i in range(13)),
])
def test_snapshot_rejects_cross_version_role_forgery_duplicates_and_limits(mutation):
    data = payload()
    mutation(data)
    with pytest.raises(ValueError):
        PlanInput.model_validate(data)


@pytest.mark.parametrize("mutation", [
    lambda f: f.update(contentUrl="http://storage/private.png"),
    lambda f: f.update(rawBytes="must-never-reach-model"),
    lambda f: f.update(sha256="bad"),
    lambda f: f.update(byteSize=8 * 1024 * 1024 + 1),
    lambda f: f.update(width=8193),
    lambda f: f.update(width=8192, height=8192),
    lambda f: f.update(format="jpg", mimeType="image/png"),
])
def test_image_metadata_rejects_binary_urls_invalid_hash_and_oversized_images(mutation):
    data = payload()
    item = image_reference()
    mutation(item["file"])
    data["references"] = [item]
    with pytest.raises(ValueError):
        PlanInput.model_validate(data)


def test_duplicate_dimension_declarations_convert_units_and_force_manual_review_on_conflict():
    first, second = reference("DIMENSION", "dim-1"), reference("DIMENSION", "dim-2")
    first["dimensions"] = [{"label": "Outer Diameter", "value": 56, "unit": "mm"}]
    second["dimensions"] = [{"label": " outer  diameter ", "value": 5.6, "unit": "cm"}]
    data = payload() | {"references": [first, second]}
    bound = PlanInput.model_validate(data)
    assert reference_consistency(bound)["status"] == "NO_DUPLICATE_LABEL_CONFLICT_DETECTED"
    assert enforce_context_constraints(executable(), bound) == executable()
    second["dimensions"][0]["value"] = 6
    bound = PlanInput.model_validate(data)
    consistency = reference_consistency(bound)
    assert consistency["status"] == "CONFLICT"
    assert consistency["source"] == "USER_DECLARATION_CONSISTENCY_CHECK"
    assert consistency["measuredGeometryChanged"] is False
    guarded = enforce_context_constraints(executable(), bound)
    assert guarded["strategy"] == "manual_review" and guarded["parameters"] == {}
    assert "系统约束复核" in guarded["rationale"]
    assert data["analysis"] == payload()["analysis"]


@pytest.mark.parametrize("value", [float("inf"), float("nan"), -1, 0, 1e6 + 1, True])
def test_declared_dimensions_require_finite_positive_bounded_numbers(value):
    item = reference("DIMENSION")
    item["dimensions"] = [{"label": "直径", "value": value, "unit": "mm"}]
    with pytest.raises(ValueError):
        PlanInput.model_validate(payload() | {"references": [item]})


def test_opening_and_unspecified_targets_cannot_become_executable_suggestions():
    bound = PlanInput.model_validate(payload())
    for target in ("B002", "B003", None):
        draft = executable(target)
        assert enforce_context_constraints(draft, bound)["strategy"] == "manual_review"
        assert draft["strategy"] == "planar_patch_v1"
    assert enforce_context_constraints(executable("B001"), bound)["strategy"] == "planar_patch_v1"


def test_legacy_empty_context_remains_compatible_and_selected_late_boundary_is_not_truncated():
    data = payload() | {"selectionContext": {}, "references": []}
    assert PlanInput.model_validate(data).selectionContext is None
    data = payload()
    data["analysis"]["boundaryLoops"] = [{"id": f"B{i:03}"} for i in range(1, 31)]
    data["selectionContext"]["selections"] = [{"boundaryLoopId": "B030", "role": "REPAIR"}]
    bound = compact_context(PlanInput.model_validate(data))
    assert bound["analysis"]["totalBoundaryLoops"] == 30
    assert bound["analysis"]["boundaryLoops"][-1]["id"] == "B030"

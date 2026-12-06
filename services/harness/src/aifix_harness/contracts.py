import json
import math
import unicodedata
from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

HARNESS_VERSION = "0.2.3a3"
METHODS = [
    {"id": "planar_patch_v1", "state": "EXPERIMENTAL",
     "requires": "目标边界methodEligibility.planar_patch_v1.eligible=true；离面残差≤0.02mm；人员确认该边界为缺损而非功能开口"},
    {"id": "cylindrical_patch_v1", "state": "EXPERIMENTAL",
     "requires": "目标边界methodEligibility.cylindrical_patch_v1.eligible=true；读取真实轴/半径、邻域径向残差≤0.2mm和缺损弧<180°；人员确认圆柱先验"},
    {"id": "mirror_patch_v1", "state": "EXPERIMENTAL",
     "requires": "conditionalStrategies登记且只有单边界；明确用户对称先验，执行前必须由人核实平面；分析不能证明对称真值"},
    {"id": "manual_review", "state": "AVAILABLE", "requires": "证据不足或不满足方法前提"},
]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class BoundarySelection(StrictModel):
    boundaryLoopId: str = Field(pattern=r"^B[0-9]{3,6}$")
    role: Literal["REPAIR", "OPENING"]
    name: str = Field(default="", max_length=80)
    note: str = Field(default="", max_length=1000)


class SelectionContext(StrictModel):
    assetVersionId: str = Field(min_length=1, max_length=100)
    revision: int = Field(ge=0)
    selections: list[BoundarySelection] = Field(default_factory=list, max_length=20)
    preserveObservedGeometry: Literal[True]
    protectionNote: str = Field(default="", max_length=2000)
    source: Literal["USER_PROVIDED"]

    @field_validator("preserveObservedGeometry", mode="before")
    @classmethod
    def exact_preservation_boolean(cls, value):
        if type(value) is not bool:
            raise ValueError("BOOLEAN_REQUIRED")
        return value

    @model_validator(mode="after")
    def unique_boundaries(self):
        ids = [selection.boundaryLoopId for selection in self.selections]
        if len(ids) != len(set(ids)):
            raise ValueError("DUPLICATE_BOUNDARY_SELECTION")
        return self


class ReferenceDimension(StrictModel):
    label: str = Field(min_length=1, max_length=100)
    value: float | int = Field(gt=0, le=1e6)
    unit: Literal["mm", "cm", "m"]

    @field_validator("label")
    @classmethod
    def nonblank_label(cls, value):
        if not value.strip():
            raise ValueError("REFERENCE_DIMENSION_LABEL_REQUIRED")
        return value

    @field_validator("value")
    @classmethod
    def finite_dimension(cls, value):
        if not math.isfinite(value) or not math.isfinite(value * 1000):
            raise ValueError("FINITE_REFERENCE_DIMENSION_REQUIRED")
        return value


class ReferenceFile(StrictModel):
    id: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=240)
    format: Literal["png", "jpg"]
    mimeType: Literal["image/png", "image/jpeg"]
    byteSize: int = Field(gt=0, le=8 * 1024 * 1024)
    sha256: str = Field(pattern=r"^[a-fA-F0-9]{64}$")
    width: int = Field(gt=0, le=8192)
    height: int = Field(gt=0, le=8192)

    @model_validator(mode="after")
    def image_metadata_consistent(self):
        if self.width * self.height > 20_000_000:
            raise ValueError("REFERENCE_IMAGE_PIXEL_LIMIT")
        expected = "image/png" if self.format == "png" else "image/jpeg"
        if self.mimeType != expected:
            raise ValueError("REFERENCE_IMAGE_FORMAT_MISMATCH")
        if "/" in self.name or "\\" in self.name:
            raise ValueError("REFERENCE_IMAGE_BASENAME_REQUIRED")
        return self


class UserReference(StrictModel):
    id: str = Field(min_length=1, max_length=100)
    assetVersionId: str = Field(min_length=1, max_length=100)
    kind: Literal["IMAGE", "NOTE", "DIMENSION"]
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=2000)
    dimensions: list[ReferenceDimension] = Field(default_factory=list, max_length=12)
    source: Literal["USER_PROVIDED"]
    visualAnalysisPerformed: Literal[False]
    file: ReferenceFile | None = None
    createdAt: str = Field(min_length=1, max_length=64)
    createdBy: str = Field(min_length=1, max_length=100)

    @field_validator("title", "createdBy")
    @classmethod
    def nonblank_reference_text(cls, value):
        if not value.strip():
            raise ValueError("REFERENCE_TEXT_REQUIRED")
        return value

    @field_validator("createdAt")
    @classmethod
    def timestamp_with_timezone(cls, value):
        if datetime.fromisoformat(value.replace("Z", "+00:00")).tzinfo is None:
            raise ValueError("REFERENCE_TIMESTAMP_TIMEZONE_REQUIRED")
        return value

    @field_validator("visualAnalysisPerformed", mode="before")
    @classmethod
    def exact_visual_boolean(cls, value):
        if type(value) is not bool:
            raise ValueError("BOOLEAN_REQUIRED")
        return value

    @model_validator(mode="after")
    def reference_shape(self):
        if self.kind == "IMAGE" and self.file is None:
            raise ValueError("IMAGE_REFERENCE_METADATA_REQUIRED")
        if self.kind != "IMAGE" and self.file is not None:
            raise ValueError("REFERENCE_KIND_FILE_MISMATCH")
        if self.kind == "DIMENSION" and not self.dimensions:
            raise ValueError("REFERENCE_DIMENSION_REQUIRED")
        if self.kind != "DIMENSION" and self.dimensions:
            raise ValueError("REFERENCE_KIND_DIMENSION_MISMATCH")
        if self.kind == "NOTE" and not self.description.strip():
            raise ValueError("REFERENCE_NOTE_REQUIRED")
        return self


class PlanInput(StrictModel):
    projectId: str = Field(min_length=1, max_length=64)
    assetVersionId: str = Field(min_length=1, max_length=100)
    goal: str = Field(min_length=1, max_length=2000)
    analysisSummary: str = Field(default="", max_length=4000)
    evidenceSource: Literal["USER_PROVIDED_SUMMARY", "MESH_ANALYSIS"]
    analysis: dict | None = None
    contextRevision: int | None = Field(default=None, ge=0, le=2**53 - 1)
    selectionContext: SelectionContext | None = None
    references: list[UserReference] = Field(default_factory=list, max_length=12)

    @field_validator("selectionContext", mode="before")
    @classmethod
    def empty_legacy_context(cls, value):
        return None if value == {} else value

    @model_validator(mode="after")
    def verify_analysis(self):
        if self.evidenceSource == "MESH_ANALYSIS":
            if not self.analysis or self.analysis.get("kind") != "MESH_ANALYSIS":
                raise ValueError("REAL_MESH_ANALYSIS_REQUIRED")
            if self.analysis.get("assetVersionId") != self.assetVersionId:
                raise ValueError("ANALYSIS_VERSION_MISMATCH")
        elif not self.analysisSummary:
            raise ValueError("USER_SUMMARY_REQUIRED_FOR_LEGACY_PROBE")
        if self.selectionContext:
            if self.selectionContext.assetVersionId != self.assetVersionId:
                raise ValueError("SELECTION_CONTEXT_VERSION_MISMATCH")
            if (self.contextRevision is not None
                    and self.contextRevision != self.selectionContext.revision):
                raise ValueError("SELECTION_CONTEXT_REVISION_MISMATCH")
            if self.selectionContext.selections:
                if self.evidenceSource != "MESH_ANALYSIS":
                    raise ValueError("BOUNDARY_SELECTION_REQUIRES_REAL_ANALYSIS")
                boundary_ids = {loop.get("id") for loop in self.analysis.get("boundaryLoops", [])}
                if any(item.boundaryLoopId not in boundary_ids
                       for item in self.selectionContext.selections):
                    raise ValueError("SELECTION_BOUNDARY_NOT_IN_ANALYSIS")
        if any(reference.assetVersionId != self.assetVersionId for reference in self.references):
            raise ValueError("REFERENCE_VERSION_MISMATCH")
        ids = [reference.id for reference in self.references]
        if len(ids) != len(set(ids)):
            raise ValueError("DUPLICATE_REFERENCE_ID")
        return self


class SymmetryPlane(StrictModel):
    normal: list[float | int] = Field(min_length=3, max_length=3)
    offsetMm: float | int
    source: Literal["user_confirmed"]

    @model_validator(mode="after")
    def finite_unit_normal(self):
        import math
        if not all(math.isfinite(value) for value in self.normal) or not math.isfinite(self.offsetMm):
            raise ValueError("FINITE_SYMMETRY_PLANE_REQUIRED")
        if abs(sum(value * value for value in self.normal) - 1) > 1e-6:
            raise ValueError("UNIT_SYMMETRY_NORMAL_REQUIRED")
        return self


class Parameters(StrictModel):
    boundaryLoopId: str | None = Field(default=None, pattern=r"^B[0-9]{3,6}$")
    symmetryPlane: SymmetryPlane | None = None


class Draft(StrictModel):
    assetVersionId: str = Field(min_length=1, max_length=100)
    strategy: Literal["planar_patch_v1", "cylindrical_patch_v1", "mirror_patch_v1", "manual_review"]
    assumptions: list[str] = Field(min_length=1, max_length=10)
    requiresHumanConfirmation: Literal[True]
    usesGPU: Literal[False]
    candidateCount: int = Field(ge=1, le=3)
    rationale: str = Field(min_length=1, max_length=1500)
    parameters: Parameters = Field(default_factory=Parameters)

    @field_validator("requiresHumanConfirmation", "usesGPU", mode="before")
    @classmethod
    def actual_boolean_required(cls, value):
        if type(value) is not bool:
            raise ValueError("BOOLEAN_REQUIRED")
        return value


def parse_draft(text: str, asset_version_id: str) -> dict:
    """Only exact JSON is accepted; never repair malformed model output silently."""
    draft = Draft.model_validate(json.loads(text))
    if draft.assetVersionId != asset_version_id:
        raise ValueError("INPUT_VERSION_MISMATCH")
    if any(not item.strip() or len(item) > 500 for item in draft.assumptions):
        raise ValueError("INVALID_ASSUMPTIONS")
    return draft.model_dump(exclude_none=True)


def reference_consistency(payload: PlanInput) -> dict:
    """Compare declarations only; never infer measured truth from a reference."""
    by_label = {}
    for reference in payload.references:
        for dimension in reference.dimensions:
            label = "".join(unicodedata.normalize("NFKC", dimension.label).lower().split())
            value_mm = dimension.value * {"mm": 1, "cm": 10, "m": 1000}[dimension.unit]
            by_label.setdefault(label, []).append({
                "referenceId": reference.id, "label": dimension.label, "valueMm": value_mm,
            })
    conflicts = [
        {"label": label, "declarations": declarations}
        for label, declarations in by_label.items()
        if any(not math.isclose(item["valueMm"], declarations[0]["valueMm"],
                                rel_tol=1e-9, abs_tol=1e-6)
               for item in declarations[1:])
    ]
    return {
        "status": "CONFLICT" if conflicts else "NO_DUPLICATE_LABEL_CONFLICT_DETECTED",
        "source": "USER_DECLARATION_CONSISTENCY_CHECK",
        "conflicts": conflicts,
        "measuredGeometryChanged": False,
        "visualAnalysisPerformed": False,
        "limitation": "仅检查同名声明尺寸的单位换算一致性，不验证尺寸真值或图片内容",
    }


def enforce_context_constraints(draft: dict, payload: PlanInput) -> dict:
    """Explicitly downgrade unsafe executable suggestions; original SDK events stay intact."""
    if draft["strategy"] == "manual_review":
        return draft
    reasons = []
    if reference_consistency(payload)["status"] == "CONFLICT":
        reasons.append("用户参考资料中的同名尺寸声明冲突，需人工核实，不能改变已有扫描几何")
    selections = payload.selectionContext.selections if payload.selectionContext else []
    if selections:
        repair_ids = {item.boundaryLoopId for item in selections if item.role == "REPAIR"}
        target = draft.get("parameters", {}).get("boundaryLoopId")
        if target is None and payload.analysis:
            boundaries = payload.analysis.get("boundaryLoops", [])
            if len(boundaries) == 1:
                target = boundaries[0].get("id")
        if target not in repair_ids:
            reasons.append("修复目标不属于已保存的REPAIR边界；OPENING及未指定区域不可封补")
    if not reasons:
        return draft
    return draft | {
        "strategy": "manual_review", "candidateCount": 1, "parameters": {},
        "rationale": "系统约束复核转为人工评审：" + "；".join(reasons) + "。模型原始建议保留于原生轨迹。",
        "assumptions": (draft["assumptions"][:9] + ["执行前必须解除已保存选区或用户声明的冲突"]),
    }


def compact_context(payload: PlanInput) -> dict:
    result = payload.model_dump(exclude_none=True)
    result["selectionContext"] = (
        payload.selectionContext.model_dump() if payload.selectionContext else {}
    )
    result["references"] = [
        reference.model_dump(exclude_none=True) | {
            "evidenceSource": "USER_PROVIDED_REFERENCE",
            "interpretation": (
                "仅使用用户填写的文字说明和声明尺寸；图片未自动识别；不代表扫描实测或真值"
            ),
        }
        for reference in payload.references
    ]
    result["referenceConsistency"] = reference_consistency(payload)
    if payload.analysis:
        analysis = {key: value for key, value in payload.analysis.items()
                    if key not in ("boundaryLoops", "source")}
        analysis["boundaryLoops"] = [
            {key: value for key, value in loop.items()
             if key not in ("points", "vertexIndices")}
            for loop in payload.analysis.get("boundaryLoops", [])[:20]
        ]
        # Saved selections may reference a boundary beyond the first preview page.
        selected_ids = {item.boundaryLoopId for item in payload.selectionContext.selections} \
            if payload.selectionContext else set()
        included = {loop.get("id") for loop in analysis["boundaryLoops"]}
        analysis["boundaryLoops"].extend(
            {key: value for key, value in loop.items()
             if key not in ("points", "vertexIndices")}
            for loop in payload.analysis.get("boundaryLoops", [])
            if loop.get("id") in selected_ids - included
        )
        analysis["totalBoundaryLoops"] = len(payload.analysis.get("boundaryLoops", []))
        result["analysis"] = analysis
    return normalize_harness_json(result)


def normalize_harness_json(value):
    """Adapt JSON numbers to the official runtime without changing finite nonzero data.

    IEEE negative zero is meaningful in raw observations but the runtime's canonical
    JSON guard rejects it. Only the model/tool transport copy maps either zero to
    ordinary positive zero; non-finite or non-JSON values fail instead of being hidden.
    """
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("NON_FINITE_HARNESS_JSON_NUMBER")
        return 0.0 if value == 0 else value
    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, list):
        return [normalize_harness_json(item) for item in value]
    if isinstance(value, dict):
        if not all(isinstance(key, str) for key in value):
            raise ValueError("NON_STRING_HARNESS_JSON_KEY")
        return {key: normalize_harness_json(item) for key, item in value.items()}
    raise ValueError("NON_JSON_HARNESS_VALUE")

import json
import math
import re
import unicodedata
from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from .parameter_options import Method, ParameterOption, explicit_cap_goal

HARNESS_VERSION = "0.2.3a3"
METHODS = [
    {"id": "planar_patch_v1", "state": "EXPERIMENTAL",
     "requires": "目标边界methodEligibility.planar_patch_v1.eligible=true；离面残差≤0.02mm；人员确认该边界为缺损而非功能开口"},
    {"id": "cylindrical_patch_v1", "state": "EXPERIMENTAL",
     "requires": "目标边界methodEligibility.cylindrical_patch_v1.eligible=true；读取真实轴/半径、邻域径向残差≤0.2mm和缺损弧<180°；人员确认圆柱先验"},
    {"id": "mirror_patch_v1", "state": "EXPERIMENTAL",
     "requires": "conditionalStrategies登记且只有单边界；明确用户对称先验，执行前必须由人核实平面；分析不能证明对称真值"},
    {"id": "radial_shell_patch_v1", "state": "EXPERIMENTAL",
     "requires": "两条边界均有radial_shell_patch_v1.eligible=true及相同boundaryLoopIds；两条都已保存为REPAIR；用户明确要求成对内外壳修复；仅规则环向采样且CPU依赖就绪时可用"},
    {"id": "freeform_patch_v1", "state": "EXPERIMENTAL",
     "requires": "目标边界freeform_patch_v1.eligible=true且已保存为REPAIR；只适用单值局部曲面，依据邻域薄板样条和四折观测留出；不是任意大缺失生成器"},
    {"id": "local_symmetry_patch_v1", "state": "EXPERIMENTAL",
     "requires": "conditionalStrategies登记；明确的局部对应部件与平面先验、REPAIR边界、RESEARCH_HYPOTHESIS研究用途；仅无贴图单材质；执行再量测并检查，不证明精细原貌"},
    {"id": "multi_boundary_patch_v1", "state": "EXPERIMENTAL",
     "requires": "multiBoundaryPatch.eligible实测通过，1至8个边界均已标记REPAIR或OPENING，仅修补REPAIR；先移除重复索引退化面，再在批准的全部边界补片。"},
    {"id": "topology_cleanup_v1", "state": "AVAILABLE",
     "requires": "仅在topologyCleanup.eligible与supportedStrategies均证实可用时清理实测退化面；保留全部顶点和非退化面；无选区，参数removeDegenerateFaces:true。"},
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


class RepairFeedback(StrictModel):
    parentTaskId: str = Field(min_length=1, max_length=100)
    rootTaskId: str = Field(min_length=1, max_length=100)
    round: int = Field(ge=1, le=2)
    assetVersionId: str = Field(min_length=1, max_length=100)
    contextRevision: int = Field(ge=0)
    status: Literal["COMPLETED", "FAILED"]
    strategy: str = Field(min_length=1, max_length=100)
    parameters: dict
    errorCode: str | None = Field(default=None, max_length=160)
    quality: dict | None = None
    source: Literal["PERSISTED_REPAIR_TASK_RESULT"]
    templateSnapshot: dict | None = None


class AutoRecognition(StrictModel):
    strategy: Method
    parameters: dict
    options: list[ParameterOption] = Field(default_factory=list,max_length=24)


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
    assetName: str | None = Field(default=None, max_length=160)
    projectName: str | None = Field(default=None, max_length=120)
    planId: str | None = Field(default=None, min_length=1, max_length=64)
    repairFeedback: RepairFeedback | None = None
    autoRecognition: AutoRecognition | None = None

    @field_validator("selectionContext", mode="before")
    @classmethod
    def empty_legacy_context(cls, value):
        return None if value == {} else value

    @model_validator(mode="after")
    def verify_analysis(self):
        supported = set((self.analysis or {}).get("supportedStrategies", []))
        if self.autoRecognition and self.autoRecognition.options:
            supported.update((self.analysis or {}).get("conditionalStrategies", []))
        if self.autoRecognition and (self.evidenceSource != "MESH_ANALYSIS" or
                self.autoRecognition.strategy not in supported or
                any(option.strategy not in supported for option in self.autoRecognition.options)):
            raise ValueError("AUTO_RECOGNITION_REQUIRES_SUPPORTED_ANALYSIS")
        if self.repairFeedback and (
                self.repairFeedback.assetVersionId != self.assetVersionId
                or self.repairFeedback.contextRevision != self.contextRevision
                or self.evidenceSource != "MESH_ANALYSIS"):
            raise ValueError("REPAIR_FEEDBACK_CONTEXT_MISMATCH")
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
    source: Literal["user_confirmed", "measured_candidate"]

    @model_validator(mode="after")
    def finite_unit_normal(self):
        import math
        if not all(math.isfinite(value) for value in self.normal) or not math.isfinite(self.offsetMm):
            raise ValueError("FINITE_SYMMETRY_PLANE_REQUIRED")
        if abs(sum(value * value for value in self.normal) - 1) > 1e-6:
            raise ValueError("UNIT_SYMMETRY_NORMAL_REQUIRED")
        return self


class FreeformOptions(StrictModel):
    smoothing: float = Field(default=.001, ge=0, le=.1, allow_inf_nan=False)
    maxDeviationMm: float = Field(default=.2, ge=.01, le=2, allow_inf_nan=False)
    targetEdgeMm: float = Field(default=2.0, ge=.2, le=10, allow_inf_nan=False)


class LocalSymmetryOptions(StrictModel):
    seamGapMm: float = Field(default=.5, ge=.05, le=2, allow_inf_nan=False)
    transitionMm: float = Field(default=6.0, ge=.5, le=20, allow_inf_nan=False)
    collarTension: float = Field(default=1.0, ge=0, le=1, allow_inf_nan=False)


class Parameters(StrictModel):
    removeDegenerateFaces: bool | None = None
    boundaryLoopId: str | None = Field(default=None, pattern=r"^B[0-9]{3,6}$")
    symmetryPlane: SymmetryPlane | None = None
    boundaryLoopIds: list[str] | None = Field(default=None, min_length=1, max_length=8)
    freeform: FreeformOptions | None = None
    reconstructionMode: Literal["RESEARCH_HYPOTHESIS"] | None = None
    localSymmetry: LocalSymmetryOptions | None = None
    donorRegion: dict | None = None

    @model_validator(mode="after")
    def valid_pair(self):
        if self.boundaryLoopIds is not None:
            if (len(set(self.boundaryLoopIds)) != len(self.boundaryLoopIds)
                    or any(not re.fullmatch(r"B[0-9]{3,6}", item) for item in self.boundaryLoopIds)
                    or self.boundaryLoopId is not None or self.symmetryPlane is not None
                    or self.freeform is not None or self.reconstructionMode is not None
                    or self.localSymmetry is not None):
                raise ValueError("EXPLICIT_DISTINCT_BOUNDARY_PAIR_REQUIRED")
        return self


class Draft(StrictModel):
    assetVersionId: str = Field(min_length=1, max_length=100)
    strategy: Literal["planar_patch_v1", "cylindrical_patch_v1", "mirror_patch_v1",
                      "radial_shell_patch_v1", "freeform_patch_v1", "local_symmetry_patch_v1", "topology_cleanup_v1", "multi_boundary_patch_v1", "manual_review"]
    assumptions: list[str] = Field(min_length=1, max_length=10)
    requiresHumanConfirmation: Literal[True]
    usesGPU: Literal[False]
    candidateCount: int = Field(ge=1, le=3)
    rationale: str = Field(min_length=1, max_length=1500)
    parameters: Parameters = Field(default_factory=Parameters)

    @model_validator(mode="after")
    def strategy_scope(self):
        if self.strategy == "topology_cleanup_v1":
            if (self.parameters.model_fields_set != {"removeDegenerateFaces"}
                    or self.parameters.removeDegenerateFaces is not True):
                raise ValueError("TOPOLOGY_CLEANUP_PARAMETERS_REQUIRED")
        elif self.strategy == "multi_boundary_patch_v1":
            if (self.parameters.model_fields_set != {"removeDegenerateFaces", "boundaryLoopIds"}
                    or self.parameters.removeDegenerateFaces is not True or not self.parameters.boundaryLoopIds):
                raise ValueError("MULTI_BOUNDARY_PARAMETERS_REQUIRED")
        elif "removeDegenerateFaces" in self.parameters.model_fields_set:
            raise ValueError("TOPOLOGY_CLEANUP_PARAMETER_OUT_OF_SCOPE")
        pair = self.parameters.boundaryLoopIds
        if self.strategy == "radial_shell_patch_v1":
            if pair is None or len(pair) != 2:
                raise ValueError("RADIAL_PAIR_PARAMETERS_REQUIRED")
        elif self.strategy != "multi_boundary_patch_v1" and pair is not None:
            raise ValueError("BOUNDARY_PAIR_ONLY_FOR_RADIAL_METHOD")
        if self.strategy == "freeform_patch_v1":
            if self.parameters.boundaryLoopId is None or self.parameters.symmetryPlane is not None:
                raise ValueError("FREEFORM_EXPLICIT_BOUNDARY_REQUIRED")
        elif self.parameters.freeform is not None:
            raise ValueError("FREEFORM_OPTIONS_ONLY_FOR_FREEFORM_METHOD")
        if self.strategy == "local_symmetry_patch_v1":
            if (self.parameters.boundaryLoopId is None or self.parameters.symmetryPlane is None
                    or self.parameters.reconstructionMode != "RESEARCH_HYPOTHESIS"):
                raise ValueError("LOCAL_SYMMETRY_RESEARCH_PRIOR_REQUIRED")
        elif self.parameters.reconstructionMode is not None or self.parameters.localSymmetry is not None:
            raise ValueError("LOCAL_SYMMETRY_PARAMETERS_ONLY_FOR_LOCAL_METHOD")
        if self.parameters.donorRegion is not None and self.strategy != "local_symmetry_patch_v1":
            raise ValueError("DONOR_REGION_REQUIRES_LOCAL_SYMMETRY")
        return self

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
    locked = payload.autoRecognition
    options = (locked.options or [ParameterOption(strategy=locked.strategy, parameters=locked.parameters)]) if locked else []
    if locked and (not any(option.matches(draft["strategy"], draft["parameters"]) for option in options)
                   or draft["candidateCount"] != 1):
        return {**draft, "strategy":"manual_review", "candidateCount":1, "parameters":{},
                "assumptions":["请核对已识别的部位和保存的用途后重新规划。"],
                "rationale":"AI 草案未匹配当前输入允许的修复方法、参数或范围，已转交人工复核。"}
    if draft["strategy"] == "manual_review":
        return draft
    reasons = []
    if (locked and locked.strategy == "local_symmetry_patch_v1"
            and any(opt.strategy == locked.strategy and
                    opt.parameters.get("donorRegion", {}).get("source") == "measured_candidate"
                    for opt in options)
            and draft["strategy"] in ("planar_patch_v1","cylindrical_patch_v1","freeform_patch_v1","multi_boundary_patch_v1")
            and not explicit_cap_goal(payload.goal)):
        reasons.append("已测得缺失部件的对侧参照。当前目标需要恢复立体部件，封口方案不能代替对应部件补建")
    parameters = draft.get("parameters", {})
    if ((parameters.get("symmetryPlane") or {}).get("source") == "measured_candidate" or parameters.get("donorRegion")) and not (locked and locked.options):
        reasons.append("实测参照必须匹配当前版本提供的候选")
    if reference_consistency(payload)["status"] == "CONFLICT":
        reasons.append("用户参考资料中的同名尺寸声明冲突，需人工核实，不能改变已有扫描几何")
    selections = payload.selectionContext.selections if payload.selectionContext else []
    if draft["strategy"] == "topology_cleanup_v1":
        analysis = payload.analysis or {}
        if (payload.evidenceSource != "MESH_ANALYSIS" or selections
                or analysis.get("topologyCleanup", {}).get("eligible") is not True
                or "topology_cleanup_v1" not in analysis.get("supportedStrategies", [])):
            reasons.append("需要当前版本实算可清理的退化面及空的边界选区")
    if draft["strategy"] == "local_symmetry_patch_v1":
        parameters = draft.get("parameters", {})
        if ("local_symmetry_patch_v1" not in (payload.analysis or {}).get("conditionalStrategies", [])
                or parameters.get("reconstructionMode") != "RESEARCH_HYPOTHESIS"
                or not any(item.boundaryLoopId == parameters.get("boundaryLoopId")
                           and item.role == "REPAIR" for item in selections)):
            reasons.append("局部对应部件需已登记条件策略、明确研究用途和已保存REPAIR目标")
    if draft["strategy"] == "freeform_patch_v1":
        target = draft.get("parameters", {}).get("boundaryLoopId")
        loops = {item.get("id"): item for item in (payload.analysis or {}).get("boundaryLoops", [])}
        checked = loops.get(target, {}).get("methodEligibility", {}).get("freeform_patch_v1", {})
        if (not checked.get("eligible")
                or not any(item.boundaryLoopId == target and item.role == "REPAIR" for item in selections)):
            reasons.append("局部自由曲面需要实际拟合通过及已保存的REPAIR边界")
    if draft["strategy"] == "multi_boundary_patch_v1":
        analysis = payload.analysis or {}
        evidence = analysis.get("multiBoundaryPatch", {})
        targets = set(draft.get("parameters", {}).get("boundaryLoopIds", []))
        measured = set(evidence.get("boundaryLoopIds", []))
        marked = {item.boundaryLoopId for item in selections if item.role == "REPAIR"}
        if (payload.evidenceSource != "MESH_ANALYSIS" or evidence.get("eligible") is not True
                or "multi_boundary_patch_v1" not in analysis.get("supportedStrategies", [])
                or not targets or targets != marked or len(selections) != len(measured)
                or measured != {item.boundaryLoopId for item in selections}
                or any(item.role not in ("REPAIR", "OPENING") for item in selections)):
            reasons.append("须标记每个实测边界的用途，只能补全已保存的REPAIR，OPENING必须保留")
    elif draft["strategy"] == "radial_shell_patch_v1":
        repair_ids = {item.boundaryLoopId for item in selections if item.role == "REPAIR"}
        pair = draft.get("parameters", {}).get("boundaryLoopIds")
        if (not isinstance(pair, list) or len(pair) != 2 or len(set(pair)) != 2
                or not set(pair).issubset(repair_ids)):
            reasons.append("环向内外壳修复的两条实际边界必须都已保存为REPAIR")
        else:
            loops = {item.get("id"): item for item in (payload.analysis or {}).get("boundaryLoops", [])}
            for target in pair:
                checked = loops.get(target, {}).get("methodEligibility", {}).get("radial_shell_patch_v1", {})
                if (not checked.get("eligible") or set(checked.get("boundaryLoopIds", [])) != set(pair)):
                    reasons.append("环向方法尚无匹配这组边界的实算适用性依据")
                    break
    elif selections:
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
    # Business labels belong to diagnostics; geometric evidence remains version-bound.
    for key in ("assetName", "projectName", "planId"):
        result.pop(key, None)
    if payload.evidenceSource == "MESH_ANALYSIS":
        result.pop("analysisSummary", None)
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

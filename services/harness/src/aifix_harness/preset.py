"""Local planning templates. No SDK, HTTP, session replay, or generated tool events."""

import json

from .contracts import (
    HARNESS_VERSION, PlanInput, enforce_context_constraints, parse_draft, reference_consistency,
)
from .managed_settings import PRESET_MODEL
from .parameter_options import explicit_cap_goal
from .vision_contracts import VisionImage, VisionTaskInput, vision_result

# Only the exact registered files may be described as pieces of this particular scan.
# No project IDs, object-store paths or results from unrelated archives are replayed.
_MESH_1221 = {
    "torsoSha256": "01f6548e0a70b24883a63f2dc0e847972aeb4a76060fe7feba9671d64af41621",
    "fragmentSha256": "a997d8fd6e0e66faeae56d8b6d0814d7714cc007eff9e20c5741f58cb6196cc3",
    "assemblySha256": "caec97d102fdb7889157024f30f9d2fb7326b857be91e72498e3dbe182e2fbef",
}
_SCANS = {
    "f5f1eff32b0b97690a9d3f73b3efe8efba5101e07872a1b8f8d897c58280aa0e": "torso",
    _MESH_1221["torsoSha256"]: "torso",
    _MESH_1221["fragmentSha256"]: "arm",
    _MESH_1221["assemblySha256"]: "joined",
}
_REFERENCES = {
    "26ec865053854f5f8b5bf1856e74f324c2b1d73e38b322bbe78d62d4ebd61d7e":
        "主体扫描中，陶俑右前臂缺失。正面观察时，该处在画面左侧。",
    "d078ab077571a63601443d28f3255a8f463d47f087056e08ccc28c914e32748f":
        "主体右袖断面呈凹形，外缘靠躯干一侧有缺口。配准时应核对外圈轮廓。",
    "c31c979ea48e2ea55b937669d1933732526b23a858113030e60d00beb08fa5c6":
        "独立右前臂分件包含衣褶和握拳。拼合时应保留指缝与握持通道。",
    "11407cdceb214b2e848d585e8a26dab66c23a1d917caa0d1bc97f6193e685c81":
        "前臂接合面内部凹入，边缘局部不完整。请与主体袖口的外缘对照。",
}


def scan_role(analysis: dict) -> str | None:
    source = (analysis.get("source") or {}).get("sha256")
    if source == _MESH_1221["torsoSha256"] and analysis.get("presetAssembly") == _MESH_1221:
        return "joined"
    return _SCANS.get(source)


def preset_vision(task: VisionTaskInput, image: VisionImage) -> dict:
    if task.model != PRESET_MODEL:
        raise ValueError("VISION_PROVIDER_OR_MODEL_MISMATCH")
    description = _REFERENCES.get(task.sourceSha256)
    return vision_result(task, image, {
        "observations": [
            "预置演示 · " + (
                "Mesh 1221 样图说明：" + description if description else
                f"这张图片没有预置说明。本地预览尺寸为 {image.width} × {image.height} 像素。"
            ),
        ],
        "uncertainties": ["请对照实物核实断口位置、朝向和应保留的开口。"],
        "limitations": ["未调用视觉模型。图片不能证明实物尺寸、隐藏形状或修复精度。"],
    })


_MULTI = "multi_boundary_patch_v1"
_CLEAN = "topology_cleanup_v1"
_RADIAL = "radial_shell_patch_v1"
_SINGLE = ("planar_patch_v1", "cylindrical_patch_v1", "freeform_patch_v1")
_SYMMETRY = ("local_symmetry_patch_v1", "mirror_patch_v1")
_NAMES = {
    _MULTI: "逐孔补面", _CLEAN: "退化面清理", _RADIAL: "内外壳成对补面",
    "planar_patch_v1": "平面补面", "cylindrical_patch_v1": "圆柱面补建",
    "freeform_patch_v1": "局部自由曲面补建", "mirror_patch_v1": "镜像补建",
    "local_symmetry_patch_v1": "局部对侧参照补建",
}


def _options(task: PlanInput, loops: dict, targets: list[str]):
    """Prefer the server's frozen selection, never infer a symmetry plane from text."""
    if task.autoRecognition:
        locked = task.autoRecognition
        yield locked.strategy, locked.parameters
        for option in locked.options:
            yield option.strategy, option.parameters
        return
    if not loops:
        yield _CLEAN, {"removeDegenerateFaces": True}
    elif targets:
        yield _MULTI, {"removeDegenerateFaces": True, "boundaryLoopIds": targets}
        if len(targets) == 2 and ("内外" in task.goal or _RADIAL in task.goal):
            yield _RADIAL, {"boundaryLoopIds": targets}
        if len(targets) == 1:
            target = targets[0]
            for method in _SINGLE:
                evidence = loops[target].get("methodEligibility", {}).get(method, {})
                for row in evidence.get("parameterCandidates", []):
                    yield method, row["parameters"]
                yield method, {"boundaryLoopId": target}


def _eligible(task: PlanInput, method: str, params: dict, loops: dict, targets: list[str]) -> bool:
    analysis = task.analysis
    if method in _SYMMETRY:
        # Conditional methods require a server-locked, measured option, not a
        # fabricated user confirmation or a field copied from a prior task.
        if (not task.autoRecognition or not task.autoRecognition.options
                or explicit_cap_goal(task.goal)
                or method not in analysis.get("conditionalStrategies", [])
                or (params.get("symmetryPlane") or {}).get("source") != "measured_candidate"):
            return False
    elif method not in analysis.get("supportedStrategies", []):
        return False
    if method == _CLEAN:
        return not loops and analysis.get("topologyCleanup", {}).get("eligible") is True
    if method == _MULTI:
        selection = task.selectionContext
        evidence = analysis.get("multiBoundaryPatch", {})
        return (evidence.get("eligible") is True and bool(targets)
                and set(evidence.get("boundaryLoopIds", [])) == set(loops)
                and len(selection.selections) == len(loops)
                and set(params.get("boundaryLoopIds", [])) == set(targets))
    if analysis.get("automaticRepairBlockers") or any(
            d.get("blocksAutomaticRepair") for d in analysis.get("diagnostics", [])):
        return False
    if method == _RADIAL:
        return len(loops) == len(targets) == 2  # Pair eligibility checked again by the contract.
    if len(targets) != 1 or params.get("boundaryLoopId") != targets[0]:
        return False
    evidence = loops[targets[0]].get("methodEligibility", {}).get(method, {})
    if method in _SYMMETRY:
        return any(row.get("parameters") == params for row in evidence.get("parameterCandidates", []))
    return method in _SINGLE and evidence.get("eligible") is True


def _rationale(task: PlanInput, method: str, targets: list[str], loops: dict) -> str:
    if method == _CLEAN:
        return "仅移除重复角点造成的零面积三角面，保留全部正常面和顶点。"
    prefix = ""
    if scan_role(task.analysis) == "joined":
        prefix = ("Mesh 1221 正面画面左侧的右前臂和手，以客户独立扫描的分件为参考。"
                  "前臂位置已预先配准，确认后由本机计算节点处理工作网格上的扫描小孔。")
    edges = sum(loops[key].get("edgeCount", 0) for key in targets)
    counts = f"（共 {edges} 条边）" if edges else ""
    return (f"{prefix}拟对已标记的 {len(targets)} 处缺损{counts}采用{_NAMES[method]}。"
            "保留现有有效表面与指定开口，执行后核对接缝和导出结果。")


def preset_plan(task: PlanInput) -> dict:
    """Build a reviewable draft from this version only; the Worker still executes it."""
    analysis = task.analysis or {}
    loops = {row["id"]: row for row in analysis.get("boundaryLoops", [])}
    selections = task.selectionContext.selections if task.selectionContext else []
    marked = {s.boundaryLoopId for s in selections if s.role == "REPAIR"}
    targets = [key for key in loops if key in marked]
    role = scan_role(analysis)
    feedback = task.repairFeedback
    reason = "没有匹配当前测量与标记的预置方案，请核对每个开口的用途和网格诊断。"
    strategy, parameters = "manual_review", {}
    if task.evidenceSource != "MESH_ANALYSIS":
        reason = "文字摘要不能作为修复依据，请先导入模型并完成网格分析。"
    elif reference_consistency(task)["status"] == "CONFLICT":
        reason = "参考资料中的同名尺寸声明存在冲突，请先核对数值和单位。"
    elif role == "torso":
        reason = ("Mesh 1221 正面画面左侧缺少陶俑的右前臂，不应直接封平袖口。"
                  "请在已登记的缺臂主体 GLB 的「方案」中点「Agent 识别并补全」，"
                  "系统会使用内置前臂参考准备工作网格。")
    elif role == "arm":
        reason = ("这是 Mesh 1221 独立扫描的右前臂与握拳，已作为内置参考。"
                  "请从缺臂主体开始修复，无需单独处理这份分件。")
    else:
        for method, params in _options(task, loops, targets):
            if not _eligible(task, method, params, loops, targets):
                continue
            if feedback and feedback.status == "FAILED" and method == feedback.strategy:
                if params == feedback.parameters:
                    reason = "上轮执行失败，预置方案没有新的适用参数，请先复核失败原因。"
                    continue
            proposal = {"strategy": method, "parameters": params, "candidateCount": 1,
                        "assumptions": [], "rationale": ""}
            if enforce_context_constraints(proposal, task)["strategy"] != method:
                continue
            strategy, parameters = method, params
            reason = _rationale(task, method, targets, loops)
            break
    assumptions = ["执行前请核对用途与测量依据。补建形状不代表已知原貌。"]
    if strategy in _SYMMETRY:
        assumptions.append("实测对称面只是参照候选，请核对部件对应关系和补建方向。")
    if feedback:
        status = "失败" if feedback.status == "FAILED" else "完成"
        assumptions.append(f"第 {feedback.round} 轮复核，上次执行{status}。请核对历史报告。")
    draft = parse_draft(json.dumps({
        "assetVersionId": task.assetVersionId, "strategy": strategy, "parameters": parameters,
        "requiresHumanConfirmation": True, "usesGPU": False, "candidateCount": 1,
        "assumptions": assumptions, "rationale": "预置演示 · " + reason,
    }), task.assetVersionId)
    return {
        "kind": "AGENT_PLAN", "status": "DRAFT_REQUIRES_REVIEW", "draft": draft,
        "evidenceSource": task.evidenceSource, "model": PRESET_MODEL,
        "harnessVersion": HARNESS_VERSION, "observedToolNames": [],
    }

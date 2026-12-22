"""Bounded model-visible admission and measured transport/usage diagnostics."""
import json

from .contracts import PlanInput


def encode(value):
    return json.dumps(value, ensure_ascii=False)


def planning_title(payload: PlanInput) -> str:
    label = " ".join((payload.assetName or "修复方案").split())[:80]
    return "RE:FORM · " + label + " · 方案规划"


def admission_prompt(payload: PlanInput, context: dict) -> str:
    # Actual measurements, references and roles are read once through the guarded
    # tool. The initial message never repeats the same large analysis payload.
    admission = {key: context[key] for key in
                 ("projectId", "assetVersionId", "goal", "evidenceSource", "contextRevision")
                 if key in context}
    if payload.evidenceSource == "USER_PROVIDED_SUMMARY":
        admission["analysisSummary"] = payload.analysisSummary
    if payload.autoRecognition:
        admission["planningMode"] = "阅读工具中的 autoRecognition.options，比较可行方法并依据测量与目标填写允许调整的参数，完整保留已确认的范围和来源。"
    return (planning_title(payload) + "\n为当前版本生成草案。"
            "先调用get_asset_analysis读取实算依据、边界角色与参考资料，再调用get_repair_methods；"
            "不要跳过工具或凭标题推断几何。\n" + encode(admission))


def planning_metrics(payload: PlanInput, context: dict, prompt: str, events: list) -> dict:
    baseline = dict(context)
    if payload.evidenceSource == "MESH_ANALYSIS":
        baseline["analysisSummary"] = payload.analysisSummary
    legacy = ("RE:FORM 修复方案规划\n为以下绑定版本规划修复草案；"
              "先检查evidenceSource与真实分析边界：\n" + encode(baseline))
    usages = []
    for event in events:
        if event.get("type") != "assistant/message":
            continue
        usage = event.get("data", {}).get("usage")
        if isinstance(usage, dict):
            usages.append(usage)
    counts = {}
    for key in ("inputTokens", "outputTokens", "totalTokens", "cacheReadTokens"):
        values = [usage[key] for usage in usages
                  if isinstance(usage.get(key), int) and not isinstance(usage[key], bool)
                  and 0 <= usage[key] <= 1_000_000_000]
        counts[key] = sum(values) if values else None
    return {
        "policy": "TOOL_GROUNDED_V1",
        "initialPromptBytes": len(prompt.encode()),
        "repeatedContextBaselineBytes": len(legacy.encode()),
        "toolContextBytes": len(encode(context).encode()),
        "observedResponseCount": len(usages),
        "providerReportedUsage": counts,
        "costEvaluated": False,
    }

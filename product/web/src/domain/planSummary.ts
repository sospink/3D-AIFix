import type { PlanDraft } from '../features/production/types';
import { batchBoundaryIds, radialBoundaryPair } from './repairTargets';

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function reason(value: unknown, depth = 0): string | null {
  if (depth > 3) return null;
  const record = object(value);
  if (!record) return null;
  for (const key of ['rationale', 'reason', 'explanation']) {
    if (typeof record[key] === 'string' && record[key].trim()) return record[key];
  }
  for (const key of ['draft', 'result', 'response']) {
    const found = reason(record[key], depth + 1);
    if (found) return found;
  }
  return null;
}
/** Projection of saved draft fields only; no invented explanation or new AI call. */
export function planSummary(draft: PlanDraft, fallbackBoundary?: string, stale = false, status?: string) {
  const raw = draft.rationale ?? '';
  let basis = raw.trim();
  if (basis.length <= 100_000) {
    try { basis = reason(JSON.parse(basis.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''))) ?? basis; }
    catch { /* The explanation may be ordinary prose, which remains unchanged. */ }
  }
  const parameterBoundary = draft.parameters?.boundaryLoopId;
  return {
    boundary: draft.strategy === 'multi_boundary_patch_v1' ? batchBoundaryIds(draft.parameters?.boundaryLoopIds)?.join(' + ') ?? '待核对边界组' : draft.strategy === 'topology_cleanup_v1' ? '整网格 · 仅移除退化面' : radialBoundaryPair(draft.parameters)?.join(' + ') || draft.boundaryLoopId || (typeof parameterBoundary === 'string' ? parameterBoundary : '') || fallbackBoundary || '未指定，需核对当前边界',
    basis: basis.length > 280 ? basis.slice(0, 280).trimEnd() + '…' : basis || '本草案未提供方法依据，请查看原文并补充核对。',
    assumptions: draft.assumptions,
    next: stale ? '输入或上下文已变化，保存当前边界后重新生成方案。'
      : draft.strategy === 'manual_review' ? '补充参考与约束，完成人工复核；当前草案不能直接执行。'
      : status === 'APPROVED' ? '查看任务进度与独立检查结果，再进行候选评审。'
      : '核对依据、边界与适用前提，人工确认后执行；计算完成后评审候选。',
    original: raw,
  };
}

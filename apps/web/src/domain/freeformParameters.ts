export interface FreeformDraft { smoothing: string; maxDeviationMm: string; targetEdgeMm: string; }
interface PlanParameters {
  status?: string;
  approvedParameters?: Record<string, unknown> | null;
  draft?: { parameters?: Record<string, unknown> } | null;
}
/** Historical execution displays approved values; editable proposals may use a local draft. */
export function displayedFreeformDraft(plan: PlanParameters | null | undefined, editing?: FreeformDraft): FreeformDraft {
  if (plan?.status === 'APPROVED') return freeformDraft(plan.approvedParameters ?? plan.draft?.parameters);
  return editing ?? freeformDraft(plan?.draft?.parameters);
}
export function freeformDraft(parameters?: Record<string, unknown>): FreeformDraft {
  const raw = parameters?.freeform;
  const settings = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  return {
    smoothing: String(settings.smoothing ?? .001),
    maxDeviationMm: String(settings.maxDeviationMm ?? .2),
    targetEdgeMm: String(settings.targetEdgeMm ?? 2),
  };
}
export function freeformParameters(draft: FreeformDraft): Record<string, number> {
  const result = { smoothing: Number(draft.smoothing), maxDeviationMm: Number(draft.maxDeviationMm),
    targetEdgeMm: Number(draft.targetEdgeMm) };
  if (Object.values(draft).some(value => !value.trim()) || !Object.values(result).every(Number.isFinite)
    || result.smoothing < 0 || result.smoothing > .1 || result.maxDeviationMm < .01 || result.maxDeviationMm > 2
    || result.targetEdgeMm < .2 || result.targetEdgeMm > 10) {
    throw new Error('自由曲面参数超出范围：平滑0–0.1，观测留出容差0.01–2mm，补片边长0.2–10mm。');
  }
  return result;
}

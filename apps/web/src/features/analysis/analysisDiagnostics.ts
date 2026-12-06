import type { MeshAnalysis } from '../production/types';

export function automaticRepairBlocked(analysis: MeshAnalysis | null | undefined) {
  return !!analysis && (!!analysis.automaticRepairBlockers?.length ||
    !!analysis.diagnostics?.some(item => item.blocksAutomaticRepair));
}
export function measuredValue(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return '未记录';
  return new Intl.NumberFormat('zh-CN', { maximumSignificantDigits: 5 }).format(value);
}

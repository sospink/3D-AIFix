import type { ContextSelection } from './contextTypes';
import type { RepairPlan } from '../production/types';
import { apiRequest } from '../../shared/api/client';

export interface SuggestedArea {
  boundaryLoopId: string;
  name: string;
  decision: 'REPAIR' | 'PRESERVE' | 'UNCERTAIN';
  role: ContextSelection['role'];
  reason: string;
  source: 'MEASUREMENT' | 'USER' | 'PRESET';
}
export interface RepairSuggestion {
  options?: import('./parameterEvidence').RepairOption[];
  id: string;
  assetVersionId: string;
  contextRevision: number;
  planId?: string | null;
  taskId?: string | null;
  summary: string;
  goal: string;
  strategy: string;
  protectionNote: string;
  items: SuggestedArea[];
  appliedSelections?: ContextSelection[] | null;
}
function endpoint(asset: string, version: string) {
  return `/assets/${encodeURIComponent(asset)}/versions/${encodeURIComponent(version)}/repair-suggestions`;
}
export async function recognize(asset: string, version: string, canWrite: boolean, signal: AbortSignal) {
  const path = endpoint(asset, version);
  const current = await apiRequest<RepairSuggestion | null>(path, { signal });
  if (current || !canWrite) return current;
  return apiRequest<RepairSuggestion>(path, { method: 'POST', body: '{}', signal });
}
export function reviseSuggestion(asset: string, version: string, previousPlanId: string) {
  return apiRequest<RepairSuggestion>(`${endpoint(asset, version)}?previousPlanId=${encodeURIComponent(previousPlanId)}`, { method: 'POST', body: '{}' });
}
export function createSuggestedPlan(asset: string, suggestion: RepairSuggestion, goal: string, selections: ContextSelection[]) {
  return apiRequest<{ id: string; planId: string; taskId: string }>(
    `${endpoint(asset, suggestion.assetVersionId)}/${encodeURIComponent(suggestion.id)}/plans`,
    { method: 'POST', body: JSON.stringify({ expectedRevision: suggestion.contextRevision, goal, selections }) },
  );
}
export function suggestedSelections(suggestion: RepairSuggestion, overrides: Record<string, ContextSelection['role']>): ContextSelection[] {
  const saved = new Map(suggestion.appliedSelections?.map(selection => [selection.boundaryLoopId, selection]));
  return suggestion.items.map(item => ({
    boundaryLoopId: item.boundaryLoopId,
    name: item.name,
    role: overrides[item.boundaryLoopId] ?? saved.get(item.boundaryLoopId)?.role ?? item.role,
    note: item.reason,
  }));
}
export function selectionSummary(selections: ContextSelection[]) {
  const count = selections.filter(item => item.role === 'REPAIR').length;
  return `发现 ${selections.length} 处开口，本次修补 ${count} 处，保留 ${selections.length - count} 处。`;
}
export function guidedParameters(plan: RepairPlan | null) {
  const draft = plan?.draft;
  if (draft && ['mirror_patch_v1','local_symmetry_patch_v1'].includes(draft.strategy)) {
    const plane = draft.parameters?.symmetryPlane as { source?: string } | undefined;
    if (plane?.source !== 'measured_candidate' || !plan?.autoRecognition?.options?.some(option => option.strategy === draft.strategy)) return null;
    return { ...draft.parameters };
  }
  if (!draft || !['planar_patch_v1', 'cylindrical_patch_v1', 'freeform_patch_v1', 'radial_shell_patch_v1',
    'multi_boundary_patch_v1', 'topology_cleanup_v1'].includes(draft.strategy)) return null;
  const parameters = { ...draft.parameters };
  if (draft.boundaryLoopId && !parameters.boundaryLoopId && !parameters.boundaryLoopIds) parameters.boundaryLoopId = draft.boundaryLoopId;
  return parameters;
}

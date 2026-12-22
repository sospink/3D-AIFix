import type { ReferenceVisionCapability, ReferenceVisionRequest } from './referenceVisionTypes';
import type { RepairReference } from './contextTypes';

/** The native image SDK returns visible observations, never measured geometry. */
export interface VisualObservations {
  observations: string[];
  uncertainties: string[];
  limitations: string[];
}
export function referenceVisionEnabled(capability?: ReferenceVisionCapability): boolean {
  return capability?.enabled === true && capability.available === true && capability.proxyImageSupported === true && capability.provider === 'proxy';
}
export function canQuoteVisionRequest(request: Pick<ReferenceVisionRequest, 'status' | 'applicable' | 'appliedReferenceId' | 'contextRevision' | 'result' | 'referenceId' | 'sourceSha256'> | null, references: RepairReference[], revision: number): boolean {
  return !!request && request.status === 'COMPLETED' && request.applicable === true && !request.appliedReferenceId &&
    request.contextRevision === revision && !!readVisualObservations(request.result) &&
    references.some(reference => reference.id === request.referenceId && reference.kind === 'IMAGE' && reference.file?.sha256 === request.sourceSha256);
}
export function readVisualObservations(value: unknown): VisualObservations | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const result = value as Record<string, unknown>;
  const valid = (items: unknown, minimum: number): items is string[] => Array.isArray(items) &&
    items.length >= minimum && items.length <= 6 && items.every(item =>
      typeof item === 'string' && item.trim().length > 0 && item.length <= 500);
  if (!valid(result.observations, 1) || !valid(result.uncertainties, 0) || !valid(result.limitations, 1)) return null;
  return { observations: [...result.observations], uncertainties: [...result.uncertainties], limitations: [...result.limitations] };
}
/** Filling a local edit field is distinct from accepting or saving an AI suggestion. */
export function visualObservationExcerpt(result: VisualObservations, maxCharacters: number, preset = false): string {
  const text = `${preset ? '预置演示说明' : 'AI可见观察'}（待人工核对）：\n${result.observations.map(item => `• ${item}`).join('\n')}\n\n仅为图像建议，不是尺寸实测或真实原貌结论。`;
  if (text.length > maxCharacters) throw new Error('观察建议超过人工说明长度上限，请手工摘录需要引用的部分；系统没有截断或保存这些建议。');
  return text;
}
export interface VisionNoteDraft {
  requestId: string; sourceSha256: string; contextRevision: number; title: string; description: string;
}
export function readVisionNoteDraft(raw: string | null, requestId: string, sourceSha256: string): VisionNoteDraft | null {
  try {
    const value = JSON.parse(raw ?? 'null') as VisionNoteDraft | null;
    if (!value || value.requestId !== requestId || value.sourceSha256 !== sourceSha256 ||
      !/^[a-f0-9]{64}$/i.test(sourceSha256) || !Number.isSafeInteger(value.contextRevision) || value.contextRevision < 0 ||
      typeof value.title !== 'string' || value.title.length > 120 || typeof value.description !== 'string' || value.description.length > 2000) return null;
    return { requestId, sourceSha256, contextRevision: value.contextRevision, title: value.title, description: value.description };
  } catch { return null; }
}
export interface PendingVisionSubmission { referenceId: string; sourceSha256: string; revision: number; idempotencyKey: string; expectedProvider: string; expectedModel: string; }
export function readPendingVisionSubmission(raw: string | null, referenceId: string): PendingVisionSubmission | null {
  try {
    const value = JSON.parse(raw ?? 'null') as PendingVisionSubmission | null;
    return value && value.referenceId === referenceId && /^[a-f0-9]{64}$/i.test(value.sourceSha256) &&
      value.expectedProvider === 'proxy' && typeof value.expectedModel === 'string' && !!value.expectedModel.trim() && value.expectedModel.length <= 256 &&
      Number.isSafeInteger(value.revision) && value.revision >= 0 && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value.idempotencyKey) ?
      { referenceId, sourceSha256: value.sourceSha256, revision: value.revision, idempotencyKey: value.idempotencyKey, expectedProvider: value.expectedProvider, expectedModel: value.expectedModel } : null;
  } catch { return null; }
}

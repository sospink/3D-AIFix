import type { GenerationSubmission } from './ExhibitGenerationControl';
import type { StageKind } from './types';

const slot = (version: string) => `exhibit:pending-generation:${version}`;

export function restoreGeneration(version: string): GenerationSubmission | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(slot(version)) ?? 'null');
    if (value && ['REFERENCE', 'TEXTURE', 'MOTION', 'SCENE'].includes(value.kind) &&
      typeof value.requestKey === 'string' && /^[\w-]{12,80}$/.test(value.requestKey) &&
      typeof value.prompt === 'string' && Number.isInteger(value.revision) &&
      Number.isFinite(value.started)) return { ...value, uncertain: true };
  } catch { /* Storage may be disabled. */ }
}

export function rememberGeneration(version: string, value?: GenerationSubmission) {
  try {
    if (value) sessionStorage.setItem(slot(version), JSON.stringify(value));
    else sessionStorage.removeItem(slot(version));
  } catch { /* The live tab still holds its request. */ }
}

export function tabReceipts(version: string): Partial<Record<StageKind,string>> {
  try {
    const data=JSON.parse(sessionStorage.getItem(`exhibit:receipts:${version}`) ?? '{}');
    return Object.fromEntries(Object.entries(data).filter(([kind,id]) =>
      ['REFERENCE','TEXTURE','MOTION','SCENE'].includes(kind) && typeof id === 'string'));
  } catch { return {}; }
}

export function rememberReceipt(version: string, kind: StageKind, id: string) {
  try { sessionStorage.setItem(`exhibit:receipts:${version}`, JSON.stringify({...tabReceipts(version), [kind]:id})); }
  catch { /* Keep the receipt in component state. */ }
}

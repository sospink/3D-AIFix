import { uploadLimitFor } from '../../domain/modelInputLimits';
import type { UploadDraft } from './uploadSession';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** The localStorage getter itself can throw in privacy-restricted browsers. */
export function browserUploadStore(): Store {
  try { return window.localStorage; }
  catch { return { getItem: () => null, setItem: () => { throw new Error('浏览器存储不可用'); }, removeItem: () => {} }; }
}
const keyFor = (username: string, projectId: string) => `reform:upload:v1:${encodeURIComponent(username)}:${encodeURIComponent(projectId)}`;
function valid(value: unknown, projectId: string): value is UploadDraft {
  if (!value || typeof value !== 'object') return false;
  const draft = value as UploadDraft;
  return draft.projectId === projectId && typeof draft.name === 'string' && draft.name.length <= 160 &&
    typeof draft.filename === 'string' && draft.filename.length <= 512 && /^[a-f0-9]{64}$/i.test(draft.sha256) &&
    Number.isSafeInteger(draft.sizeBytes) && draft.sizeBytes > 0 && draft.sizeBytes <= uploadLimitFor(draft.filename) &&
    ['mm', 'cm', 'm'].includes(draft.units) && ['Y', 'Z'].includes(draft.upAxis) &&
    (draft.sourceType === undefined || ['SCAN', 'LOCAL_IMPORT'].includes(draft.sourceType)) &&
    typeof draft.idempotencyKey === 'string' && /^[a-zA-Z0-9_-]{8,80}$/.test(draft.idempotencyKey) &&
    (draft.sessionId === undefined || typeof draft.sessionId === 'string' && /^[a-zA-Z0-9_-]{8,80}$/.test(draft.sessionId)) &&
    typeof draft.createdAt === 'string' && Number.isFinite(Date.parse(draft.createdAt));
}
function clean(draft: UploadDraft): UploadDraft {
  return { projectId: draft.projectId, name: draft.name, filename: draft.filename, sizeBytes: draft.sizeBytes,
    sha256: draft.sha256, units: draft.units, upAxis: draft.upAxis, ...(draft.sourceType ? { sourceType: draft.sourceType } : {}), idempotencyKey: draft.idempotencyKey,
    ...(draft.sessionId ? { sessionId: draft.sessionId } : {}), createdAt: draft.createdAt };
}
export function readUploadDrafts(store: Store, username: string, projectId: string): UploadDraft[] {
  try {
    const parsed: unknown = JSON.parse(store.getItem(keyFor(username, projectId)) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(item => valid(item, projectId)).slice(0, 12).map(clean) : [];
  } catch { return []; }
}
export function saveUploadDraft(store: Store, username: string, projectId: string, draft: UploadDraft): boolean {
  if (!valid(draft, projectId)) return false;
  try {
    const items = readUploadDrafts(store, username, projectId).filter(item => item.idempotencyKey !== draft.idempotencyKey);
    store.setItem(keyFor(username, projectId), JSON.stringify([clean(draft), ...items].slice(0, 12)));
    return true;
  } catch { return false; }
}
export function removeUploadDraft(store: Store, username: string, projectId: string, idempotencyKey: string): boolean {
  try {
    const items = readUploadDrafts(store, username, projectId).filter(item => item.idempotencyKey !== idempotencyKey);
    if (items.length) store.setItem(keyFor(username, projectId), JSON.stringify(items));
    else store.removeItem(keyFor(username, projectId));
    return true;
  } catch { return false; }
}

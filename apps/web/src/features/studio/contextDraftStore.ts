import type { RepairContextDraft } from './contextTypes';
interface DraftStorage { getItem(key: string): string | null; setItem(key: string, value: string): void; }
export function contextDraftStorageKey(username: string, assetId: string) {
  return `aifix-context-draft:${encodeURIComponent(username)}:${encodeURIComponent(assetId)}`;
}
/** Only small, typed user annotations are restored; no references/files/credentials. */
export function readContextDrafts(storage: DraftStorage, key: string): Record<string, RepairContextDraft> {
  try {
    const raw = storage.getItem(key);
    if (!raw || raw.length > 262144) return {};
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    const result: Record<string, RepairContextDraft> = {};
    for (const [versionId, value] of Object.entries(data).slice(-20)) {
      if (!value || typeof value !== 'object') continue;
      const draft = value as RepairContextDraft;
      if (versionId === '__proto__' || versionId === 'constructor' || draft.assetVersionId !== versionId ||
        !Number.isInteger(draft.baseRevision) || draft.baseRevision < 0 ||
        typeof draft.protectionNote !== 'string' || draft.protectionNote.length > 2000 ||
        !Array.isArray(draft.selections) || draft.selections.length > 20 ||
        draft.selections.some(item => !item || typeof item.boundaryLoopId !== 'string' ||
          !['REPAIR', 'OPENING'].includes(item.role) || typeof item.note !== 'string' || item.note.length > 1000 ||
          item.name !== undefined && (typeof item.name !== 'string' || item.name.length > 80))) continue;
      result[versionId] = { assetVersionId: versionId, baseRevision: draft.baseRevision, protectionNote: draft.protectionNote,
        selections: draft.selections.map(item => ({ boundaryLoopId: item.boundaryLoopId, role: item.role, note: item.note, ...(item.name === undefined ? {} : { name: item.name }) })) };
    }
    return result;
  } catch { return {}; }
}
export function persistContextDrafts(storage: DraftStorage, key: string, drafts: Record<string, RepairContextDraft>) {
  try { storage.setItem(key, JSON.stringify(drafts)); } catch { /* In-memory draft and leave confirmation remain available. */ }
}

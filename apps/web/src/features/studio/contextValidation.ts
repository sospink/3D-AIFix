import type { ContextSelection, ReferenceInput, RepairContextBundle, RepairContextDraft, RepairContextSnapshot } from './contextTypes';

export function validateSelections(selections: ContextSelection[], boundaryIds: string[]) {
  const seen = new Set<string>();
  for (const selection of selections) {
    if (!boundaryIds.includes(selection.boundaryLoopId)) throw new Error('标记中包含不属于当前模型的边界，请重新选择。');
    if (seen.has(selection.boundaryLoopId)) throw new Error('同一边界不能同时标为待修复与保留开口。');
    if (selection.note.length > 1000 || (selection.name?.length ?? 0) > 80) throw new Error('区域名称或说明超过长度限制。');
    seen.add(selection.boundaryLoopId);
  }
}
export function validateReference(input: ReferenceInput, file?: File, editing = false) {
  if (!input.title.trim() || input.title.length > 120) throw new Error('请填写不超过120字的参考名称。');
  if (input.description.length > 2000) throw new Error('参考说明不能超过2000字。');
  if (input.kind === 'NOTE' && !input.description.trim()) throw new Error('请填写参考说明。');
  if (input.kind === 'DIMENSION' && (!input.dimensions?.length || input.dimensions.some(item => !item.label.trim() || !Number.isFinite(item.value) || item.value <= 0 || !['mm', 'cm', 'm'].includes(item.unit)))) {
    throw new Error('请填写尺寸名称、正数数值和单位。');
  }
  if (input.kind === 'IMAGE' && !editing && (!file || !['image/png', 'image/jpeg'].includes(file.type) || !file.size || file.size > 8 * 1024 * 1024)) {
    throw new Error('请上传不超过8MB的PNG或JPEG图片。');
  }
}
export function referenceContentPath(value: string, origin: string, download = false) {
  const url = new URL(value, origin);
  if (url.origin !== origin || !/^\/api\/v1\/assets\/[^/]+\/versions\/[^/]+\/references\/[^/]+\/content$/.test(url.pathname) || url.search || url.hash) throw new Error('参考文件必须使用平台授权地址。');
  return url.pathname + (download ? '?download=true' : '');
}
export function contextForView(readOnlyVersion: boolean, current: RepairContextBundle | null, snapshot?: RepairContextSnapshot): RepairContextBundle | null {
  return readOnlyVersion ? snapshot ? { ...snapshot, readOnly: true } : null : current;
}
export function historicalContextSnapshot(versionKind: string | undefined, candidateSnapshot?: RepairContextSnapshot, historicalInputSnapshot?: RepairContextSnapshot) {
  return versionKind === 'CANDIDATE' ? candidateSnapshot : historicalInputSnapshot;
}
export function contextDraftDirty(bundle: RepairContextBundle | null, draft?: RepairContextDraft | null) {
  return !!bundle && !!draft && (JSON.stringify(draft.selections) !== JSON.stringify(bundle.selectionContext.selections) || draft.protectionNote !== bundle.selectionContext.protectionNote);
}
export function discardContextDraft(drafts: Record<string, RepairContextDraft>, versionId: string) {
  const next = { ...drafts }; delete next[versionId]; return next;
}

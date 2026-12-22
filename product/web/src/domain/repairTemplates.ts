import type { AppliedTemplate, RepairTemplateInput, RepairTemplate } from '../features/production/types';
export function validateTemplate(input: RepairTemplateInput) {
  for (const [value, max, label] of [[input.name, 80, '模板名称'], [input.description, 500, '模板说明'], [input.goal, 1600, '修复目标'], [input.constraints, 300, '文字约束']] as const) {
    if (typeof value !== 'string' || value.length > max) throw new Error(`${label}最多${max}字。`);
  }
  if (!input.name.trim() || !input.goal.trim()) throw new Error('模板名称与修复目标不能为空。');
}
export function templateGoal(template: Pick<RepairTemplateInput, 'goal' | 'constraints'>) {
  return [template.goal.trim(), template.constraints.trim() ? `文字约束：${template.constraints.trim()}` : ''].filter(Boolean).join('\n\n');
}
export function applyTemplateGoal(current: string, template: RepairTemplate, mode: 'replace' | 'merge') {
  if (template.deleted || !template.enabled) throw new Error('该模板已删除或停用，请重新选择。');
  const next = mode === 'merge' ? [current.trim(), templateGoal(template)].filter(Boolean).join('\n\n') : templateGoal(template);
  if (next.length > 2000) throw new Error('合并后的目标超过2000字，请缩短当前目标或选择替换。');
  return next;
}
export function editableGoal(value: string) { return value.split('\n\n选定待修复边界：')[0]; }
export interface TemplateEditorDraft { input: RepairTemplateInput; baseRevision: number; }
export function readTemplateDraft(value: string | null): TemplateEditorDraft | null {
  try { if (!value || value.length > 20000) return null; const draft = JSON.parse(value);
    if (!draft.input || [['name', 80], ['description', 500], ['goal', 1600], ['constraints', 300]].some(([field, max]) => typeof draft.input[field] !== 'string' || draft.input[field].length > Number(max))) return null;
    if (!Number.isInteger(draft.baseRevision) || draft.baseRevision < 0 || typeof draft.input.enabled !== 'boolean') return null;
    return { input: { name: draft.input.name, description: draft.input.description, goal: draft.input.goal, constraints: draft.input.constraints, enabled: draft.input.enabled }, baseRevision: draft.baseRevision };
  } catch { return null; }
}
export function readAppliedTemplate(value: string | null): AppliedTemplate | null {
  try { if (!value || value.length > 2000) return null; const item = JSON.parse(value);
    return typeof item.id === 'string' && item.id.length > 0 && Number.isInteger(item.revision) && item.revision >= 1 && typeof item.name === 'string' && item.name.length <= 80 ? { id: item.id, revision: item.revision, name: item.name } : null;
  } catch { return null; }
}
export function sameTemplateAttribution(left: { id: string; revision: number } | null | undefined, right: { id: string; revision: number } | null | undefined) {
  return !left && !right || !!left && !!right && left.id === right.id && left.revision === right.revision;
}

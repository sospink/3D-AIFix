import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTemplateGoal, editableGoal, readAppliedTemplate, readTemplateDraft, sameTemplateAttribution, validateTemplate } from './repairTemplates';
import type { RepairTemplate } from '../features/production/types';
const template: RepairTemplate = { id: 't1', projectId: 'p1', revision: 3, name: '平面局部修复', description: '仅作为目标起点',
  goal: '补齐已选定的缺口', constraints: '保留功能开口', enabled: true, deleted: false };
test('applying a template changes only composed target text and preserves the supplied template/context objects', () => {
  const before = structuredClone(template);
  assert.equal(applyTemplateGoal('原始目标', template, 'replace'), '补齐已选定的缺口\n\n文字约束：保留功能开口');
  assert.equal(applyTemplateGoal('原始目标', template, 'merge'), '原始目标\n\n补齐已选定的缺口\n\n文字约束：保留功能开口');
  assert.deepEqual(template, before);
  assert.throws(() => applyTemplateGoal('', { ...template, enabled: false }, 'replace'));
  assert.throws(() => applyTemplateGoal('', { ...template, deleted: true }, 'replace'));
  assert.throws(() => applyTemplateGoal('x'.repeat(2000), template, 'merge'));
});
test('a new template is extracted without planner-injected boundary markers and enforces individual field limits', () => {
  assert.equal(editableGoal('人工目标\n\n选定待修复边界：B001'), '人工目标');
  assert.throws(() => validateTemplate({ ...template, goal: 'x'.repeat(1601) }));
  assert.throws(() => validateTemplate({ ...template, constraints: 'x'.repeat(301) }));
  assert.throws(() => validateTemplate({ ...template, name: ' ' }));
});
test('asset-local template attribution retains the exact revision, and clearing or changing it invalidates the previous plan reference', () => {
  const selected = readAppliedTemplate(JSON.stringify({ id: 't1', revision: 3, name: '当时名称' }));
  assert.deepEqual(selected, { id: 't1', revision: 3, name: '当时名称' });
  assert.equal(sameTemplateAttribution(selected, template), true);
  assert.equal(sameTemplateAttribution(selected, { id: 't1', revision: 4 }), false);
  assert.equal(sameTemplateAttribution(null, template), false);
  assert.equal(sameTemplateAttribution(null, null), true);
  assert.equal(readAppliedTemplate('null'), null);
  assert.equal(readAppliedTemplate('{"id":"t1","revision":0,"name":"bad"}'), null);
});
test('an interrupted partial template editor draft can recover without rebasing its optimistic revision', () => {
  const input = { name: '', description: '未完成的说明', goal: '', constraints: '', enabled: true };
  assert.deepEqual(readTemplateDraft(JSON.stringify({ input, baseRevision: 2 })), { input, baseRevision: 2 });
  assert.equal(readTemplateDraft('{bad'), null);
  assert.equal(readTemplateDraft(JSON.stringify({ input, baseRevision: -1 })), null);
});

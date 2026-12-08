import assert from 'node:assert/strict';
import test from 'node:test';
import { roleNavigation, activeNavigationGroup, navigationCommands } from './roleNavigation';
import type { ProjectRole, Route } from '../features/production/types';

const forRole = (projectRole: ProjectRole) => roleNavigation({
  role: 'MEMBER', projectRole, projectId: 'p', archived: false, assetId: 'a',
});
const pages = (projectRole: ProjectRole) => forRole(projectRole).flatMap(group => group.items).map(item => item.route.page);

test('administrator categories provide global management and explicit project business context', () => {
  const groups = roleNavigation({ role: 'ADMIN', projectId: '', archived: false, assetId: '' });
  assert.deepEqual(groups.map(group => group.label), ['平台总览', '项目业务', '平台管理']);
  const items = groups.flatMap(group => group.items);
  assert.equal(items.find(item => item.id === 'users')?.route.projectId, '');
  assert.equal(items.find(item => item.id === 'sources')?.disabled, true);
  assert.equal(items.find(item => item.id === 'harness')?.disabled, true);
  assert.equal(items.find(item => item.id === 'monitoring')?.route.adminPanel, 'monitoring');
  assert.ok(!items.some(item => ['studio', 'import', 'models', 'system'].includes(item.id)));
});
test('operator has capture and repair but no administrator configuration shortcuts', () => {
  assert.ok(!pages('EDITOR').includes('import'));
  assert.ok(pages('EDITOR').includes('sources'));
  assert.ok(pages('EDITOR').includes('templates'));
  assert.ok(!pages('EDITOR').includes('harness'));
  assert.ok(!pages('EDITOR').includes('resources'));
  assert.ok(forRole('EDITOR').flatMap(group => group.items).every(item => !item.route.adminPanel));
  assert.equal(forRole('EDITOR').at(-1)?.label, '协作信息');
});
test('reviewer enters comparison from an asset, without a model-dependent menu shortcut', () => {
  const groups = forRole('REVIEWER');
  assert.equal(groups[0].label, '评审工作台');
  assert.ok(!groups.flatMap(group => group.items).some(item => item.id === 'studio'));
  assert.ok(pages('REVIEWER').includes('assets'));
  for (const page of ['import', 'sources', 'templates', 'harness']) assert.ok(!pages('REVIEWER').includes(page as Route['page']));
});
test('visitor is oriented around browsing and never receives edit-only navigation', () => {
  assert.equal(forRole('VIEWER')[0].label, '资产浏览');
  assert.ok(pages('VIEWER').includes('archives'));
  assert.ok(pages('VIEWER').includes('tasks'));
  assert.ok(!pages('VIEWER').includes('import'));
  assert.ok(!pages('VIEWER').includes('templates'));
  assert.equal(forRole('VIEWER').flatMap(group => group.items).find(item => item.id === 'people')?.label, '项目成员');
});
test('owner gets collaboration management, while project-local roles remain contextual', () => {
  assert.equal(forRole('OWNER').at(-1)?.label, '协作管理');
  const people = forRole('OWNER').flatMap(group => group.items).find(item => item.id === 'people');
  assert.equal(people?.label, '人员与权限');
  assert.equal(people?.route.projectId, 'p');
  assert.equal(people?.route.page, 'users');
});
test('archived projects keep history and IAM, without acquisition or import actions', () => {
  const groups = roleNavigation({ role: 'MEMBER', projectRole: 'OWNER', projectId: 'p', archived: true, assetId: 'a' });
  const items = groups.flatMap(group => group.items);
  assert.ok(!items.some(item => ['import', 'sources'].includes(item.id)));
  assert.ok(items.some(item => item.id === 'archives'));
  assert.ok(items.some(item => item.id === 'people'));
});
test('model-specific destinations stay out of the menu with or without a selected model', () => {
  assert.deepEqual(roleNavigation({ role: 'MEMBER', projectId: '', archived: false, assetId: '' }).flatMap(group => group.items).map(item => item.id), ['projects']);
  const items = roleNavigation({ role: 'MEMBER', projectRole: 'EDITOR', projectId: 'p', archived: false, assetId: '' }).flatMap(group => group.items);
  assert.ok(!items.some(item => ['studio', 'import'].includes(item.id)));
  assert.ok(!pages('EDITOR').includes('studio'));
});
test('active category follows deep links and never marks an unrelated personal page', () => {
  assert.equal(activeNavigationGroup(forRole('EDITOR'), { page: 'studio', projectId: 'p', assetId: 'a' }), 'repair');
  assert.equal(activeNavigationGroup(forRole('VIEWER'), { page: 'archives', projectId: 'p', assetId: '', archiveId: 'r' }), 'archives');
  assert.equal(activeNavigationGroup(forRole('OWNER'), { page: 'members', projectId: 'p', assetId: '' }), 'collaboration');
  assert.equal(activeNavigationGroup(forRole('VIEWER'), { page: 'account', projectId: 'p', assetId: '' }), null);
  assert.equal(activeNavigationGroup(forRole('REVIEWER'), { page: 'studio', projectId: 'p', assetId: 'a', studioView: 'compare' }), 'read-work');
  assert.equal(activeNavigationGroup(forRole('EDITOR'), { page: 'import', projectId: 'p', assetId: '' }), 'repair');
});
test('each role has one destination identity per submenu entry', () => {
  for (const role of ['OWNER', 'EDITOR', 'REVIEWER', 'VIEWER'] as const) {
    const items = forRole(role).flatMap(group => group.items);
    assert.equal(new Set(items.map(item => item.id)).size, items.length);
    assert.equal(new Set(items.map(item => JSON.stringify(item.route))).size, items.length);
  }
});
test('command search shares the same role catalogue and excludes unavailable actions', () => {
  const viewer = navigationCommands(forRole('VIEWER'));
  assert.ok(viewer.every(item => !['import', 'sources', 'templates', 'harness'].includes(item.id)));
  const admin = navigationCommands(roleNavigation({ role: 'ADMIN', projectId: '', archived: false, assetId: '' }));
  assert.ok(admin.some(item => item.id === 'users'));
  assert.ok(admin.every(item => !['studio', 'import', 'harness', 'assets'].includes(item.id)));
});

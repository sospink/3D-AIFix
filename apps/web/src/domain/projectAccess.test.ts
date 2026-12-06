import test from 'node:test';
import assert from 'node:assert/strict';
import { canEditProjectContent, canManageProject, canReviewProjectContent, projectArchived } from './projectAccess';
import type { Project, Session } from '../features/production/types';
const owner: Session = { authenticated: true, username: 'owner', displayName: '所有者', role: 'MEMBER' };
const admin: Session = { ...owner, username: 'admin', role: 'ADMIN' };
const project: Project = { id: 'p', name: '项目', description: '', ownerUsername: 'owner', currentRole: 'OWNER', status: 'ACTIVE', revision: 0 };
test('archiving a project blocks content writes even for admin while IAM lifecycle management remains possible', () => {
  const archived = { ...project, status: 'ARCHIVED' as const, revision: 1 };
  assert.equal(canEditProjectContent(archived, admin), false);
  assert.equal(canReviewProjectContent(archived, admin), false);
  assert.equal(canEditProjectContent(archived, owner), false);
  assert.equal(canManageProject(archived, owner), true);
  assert.equal(canManageProject(archived, admin), true);
});
test('restoring re-enables only the existing project role permissions', () => {
  assert.equal(canEditProjectContent({ ...project, currentRole: 'EDITOR' }, owner), true);
  assert.equal(canReviewProjectContent({ ...project, currentRole: 'EDITOR' }, owner), false);
  assert.equal(canEditProjectContent({ ...project, currentRole: 'REVIEWER' }, owner), false);
  assert.equal(canReviewProjectContent({ ...project, currentRole: 'REVIEWER' }, owner), true);
  assert.equal(canEditProjectContent({ ...project, currentRole: 'VIEWER' }, owner), false);
  assert.equal(projectArchived(project), false, 'asset adoption status cannot archive a project');
  assert.equal(canEditProjectContent(project, { ...admin, authenticated: false }), false);
});

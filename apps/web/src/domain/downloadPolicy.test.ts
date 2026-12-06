import test from 'node:test';
import assert from 'node:assert/strict';
import { allDownloadRules, cloneDownloadRules, downloadPolicyCacheKey, modelDownloadCategory, readDownloadPolicyDraft, sameDownloadRules, validateDownloadRules, type DownloadPolicy } from './downloadPolicy';
test('file access rules require the full four-role six-boolean matrix without extra keys or truthy substitutes', () => {
  const rules = allDownloadRules(true);
  assert.equal(validateDownloadRules(rules), true);
  assert.equal(validateDownloadRules({ ...rules, ADMIN: rules.OWNER }), false);
  assert.equal(validateDownloadRules({ ...rules, VIEWER: { ...rules.VIEWER, SOURCE: 1 } }), false);
  assert.equal(validateDownloadRules({ ...rules, OWNER: { SOURCE: true } }), false);
  assert.equal(validateDownloadRules({ ...rules, REVIEWER: { ...rules.REVIEWER, SECRET: true } }), false);
});
test('report files take precedence while preview and patch bytes follow their owning version kind', () => {
  assert.equal(modelDownloadCategory({ kind: 'SOURCE' }, { role: 'source' }), 'SOURCE');
  assert.equal(modelDownloadCategory({ kind: 'CANONICAL' }, { role: 'preview' }), 'WORKING');
  assert.equal(modelDownloadCategory({ kind: 'CANDIDATE' }, { role: 'preview' }), 'CANDIDATE');
  assert.equal(modelDownloadCategory({ kind: 'CANDIDATE' }, { role: 'patch' }), 'CANDIDATE');
  assert.equal(modelDownloadCategory({ kind: 'CANDIDATE' }, { role: 'REPORT' }), 'REPORT');
});
test('policy drafts preserve their original revision and immutable base through route recovery and allow-all edits', () => {
  const base = allDownloadRules(true), edited = cloneDownloadRules(base); edited.OWNER.SOURCE = false;
  assert.equal(base.OWNER.SOURCE, true);
  const draft = readDownloadPolicyDraft(JSON.stringify({ baseRevision: 3, rules: edited, baseRules: base }));
  assert.equal(draft?.baseRevision, 3); assert.equal(draft?.rules.OWNER.SOURCE, false); assert.equal(draft?.baseRules.OWNER.SOURCE, true);
  assert.equal(sameDownloadRules(draft!.rules, draft!.baseRules), false);
  assert.equal(readDownloadPolicyDraft(JSON.stringify({ ...draft, baseRevision: -1 })), null);
  assert.equal(readDownloadPolicyDraft(JSON.stringify({ ...draft, rules: {} })), null);
  assert.equal(readDownloadPolicyDraft('broken'), null);
});
test('thumbnail and model cache keys change with identity, revision, project role and actual effective permissions', () => {
  const policy: DownloadPolicy = { projectId: 'p', revision: 3, rules: allDownloadRules(true), currentRole: 'OWNER',
    effective: allDownloadRules(true).OWNER, canManage: true, updatedAt: null, updatedBy: null };
  const original = downloadPolicyCacheKey('alice|ADMIN|p|OWNER', policy);
  assert.notEqual(original, downloadPolicyCacheKey('bob|ADMIN|p|OWNER', policy));
  assert.notEqual(original, downloadPolicyCacheKey('alice|ADMIN|p|OWNER', { ...policy, revision: 4 }));
  assert.notEqual(original, downloadPolicyCacheKey('alice|ADMIN|p|OWNER', { ...policy, currentRole: 'VIEWER' }));
  assert.notEqual(original, downloadPolicyCacheKey('alice|ADMIN|p|OWNER', { ...policy, effective: { ...policy.effective, WORKING: false } }));
  assert.notEqual(original, downloadPolicyCacheKey('alice|ADMIN|p|OWNER', null));
});

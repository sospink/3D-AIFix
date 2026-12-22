import test from 'node:test';
import assert from 'node:assert/strict';
import { evidencePresentation, evidenceVerificationLabel } from './archiveEvidence';

test('only confirmed evidence is presented as stored; submission and unknown status never imply success', () => {
  assert.equal(evidencePresentation('CONFIRMED').label, '已存证');
  for (const status of ['PENDING', 'PROCESSING', 'FAILED', 'NOT_REQUESTED', undefined, 'SUBMITTED']) {
    assert.notEqual(evidencePresentation(status).tone, 'success');
  }
  assert.equal(evidencePresentation(undefined).label, '存证状态待确认');
});

test('automatic refresh is restricted to pending work and excludes historical, failed and unknown records', () => {
  assert.equal(evidencePresentation('PENDING').pending, true);
  assert.equal(evidencePresentation('PROCESSING').pending, true);
  for (const status of ['CONFIRMED', 'FAILED', 'NOT_REQUESTED', 'UNKNOWN', undefined]) {
    assert.equal(evidencePresentation(status).pending, false);
  }
});

test('unavailable services and denied files are distinguished from mismatching evidence', () => {
  assert.equal(evidenceVerificationLabel('chain', 'MATCH'), '链上摘要一致');
  assert.equal(evidenceVerificationLabel('files', 'MATCH'), '关联文件完整性一致');
  assert.notEqual(evidenceVerificationLabel('chain', 'UNAVAILABLE'), evidenceVerificationLabel('chain', 'MISMATCH'));
  assert.notEqual(evidenceVerificationLabel('files', 'FORBIDDEN'), evidenceVerificationLabel('files', 'MISMATCH'));
  assert.equal(evidenceVerificationLabel('chain', 'UNRECOGNIZED'), '暂时无法核验链上记录');
});

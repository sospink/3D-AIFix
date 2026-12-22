import test from 'node:test';
import assert from 'node:assert/strict';
import { allowLeaving, registerLeaveGuard } from '../production/leaveGuard';
test('one centralized guard blocks navigation or logout and asks once', () => {
  const ref = { current: null as (() => boolean) | null }; let asked = 0;
  const remove = registerLeaveGuard(ref, () => { asked += 1; return false; });
  assert.equal(allowLeaving(ref), false); assert.equal(asked, 1);
  remove(); assert.equal(allowLeaving(ref), true);
});
test('an old screen cleanup cannot unregister a newly mounted screen guard', () => {
  const ref = { current: null as (() => boolean) | null };
  const old = registerLeaveGuard(ref, () => true);
  registerLeaveGuard(ref, () => false);
  old(); assert.equal(allowLeaving(ref), false);
});

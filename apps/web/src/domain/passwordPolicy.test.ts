import assert from 'node:assert/strict';
import test from 'node:test';
import { validateNewPassword } from '../features/production/api';

test('numeric and other six-character passwords pass without composition restrictions', () => {
  for (const password of ['123456', 'abcdef', '!!!!!!', '123456789', '中文密码六位']) {
    assert.doesNotThrow(() => validateNewPassword(password));
  }
  assert.throws(() => validateNewPassword('12345'));
});
test('UTF-8 bcrypt boundary is validated before submission', () => {
  assert.doesNotThrow(() => validateNewPassword('a'.repeat(72)));
  assert.doesNotThrow(() => validateNewPassword('密'.repeat(24)));
  assert.throws(() => validateNewPassword('a'.repeat(73)));
  assert.throws(() => validateNewPassword('密'.repeat(25)));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectNativeBoot } from './nativeBoot';

function document(markers: Record<string, string>) {
  return { querySelector: (selector: string) => selector in markers ? { textContent: markers[selector] } : null };
}
test('HTTP-loaded empty document and injection readiness do not prove client boot', () => {
  assert.equal(inspectNativeBoot(document({})), 'loading');
  assert.equal(inspectNativeBoot(document({ '[data-dsh-boot]': 'HARNESS Loading plugins…' })), 'loading');
  assert.equal(inspectNativeBoot(document({ '[data-shell-bottom]': '' })), 'loading');
});
test('official bootstrap failure wins even when stale frame markers exist', () => {
  assert.equal(inspectNativeBoot(document({ '[data-dsh-boot]': 'HARNESS Failed to load plugins ui-locale', '[data-shell-bottom]': '', '[data-shell-overlay]': '' })), 'failed');
});
test('ready requires the native frame and the loaded read-only history interface', () => {
  assert.equal(inspectNativeBoot(document({ '[data-shell-bottom]': '', '[data-shell-overlay]': '' })), 'loading');
  assert.equal(inspectNativeBoot(document({ '[data-shell-bottom]': '', '[data-shell-overlay]': '',
    '[data-reform-console-ready="true"]': '' })), 'ready');
});

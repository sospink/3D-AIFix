import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memorySizeLabel } from './platformMemory';

test('missing JVM measurements never display a fabricated zero', () => {
  for (const value of [undefined, null, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(memorySizeLabel(value), '未采集');
  }
  assert.equal(memorySizeLabel(0), '0 MiB');
});

test('JVM byte measurements use explicit binary MiB units', () => {
  assert.equal(memorySizeLabel(1572864), '1.5 MiB');
  assert.equal(memorySizeLabel(1048576 * 512), '512 MiB');
});

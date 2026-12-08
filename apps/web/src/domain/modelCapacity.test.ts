import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMeshUpload } from './modelInputLimits';

for (const [name, mib] of [['scan.GLB', 256], ['scan.stl', 256], ['scan.obj', 200], ['scan.ply', 200]] as const) {
  test(`${name} uses its format-specific inclusive byte boundary`, () => {
    validateMeshUpload({ name, size: mib * 1024 ** 2 });
    assert.throws(() => validateMeshUpload({ name, size: mib * 1024 ** 2 + 1 }));
  });
}

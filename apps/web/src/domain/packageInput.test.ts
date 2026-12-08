import test from 'node:test';
import assert from 'node:assert/strict';
import { hasImportInput, inspectPackageInput } from '../features/import/packageInput';
import { canCreateAsset } from './workflow';
import type { ImportWizardState } from '../types';

function zipFile() {
  const bytes = new Uint8Array(40);
  bytes.set([0x50, 0x4b, 3, 4]);
  return new File([bytes], 'tray-resources.zip');
}
test('ZIP selection records pending server normalization without inventing a parsed mesh', async () => {
  const file = zipFile(), packageInput = await inspectPackageInput(file);
  const wizard: ImportWizardState = { project: 'p', sourceMode: 'upload', sourceType: '本地导入',
    device: '', operator: '', unit: 'mm', upAxis: 'Y-Up', assetName: 'Tray', files: [
      { id: 'f', role: '主模型', file, fileName: file.name, status: 'ready', meta: '待服务端规范化' },
    ], packageInput, unitConfirmed: false };
  assert.equal(wizard.parsedModel, undefined);
  assert.equal(hasImportInput(wizard), true);
  assert.equal(canCreateAsset(wizard), false);
  assert.equal(canCreateAsset({ ...wizard, unitConfirmed: true }), true);
  assert.equal(hasImportInput({ ...wizard, files: [] }), false);
  assert.equal(canCreateAsset({ ...wizard, files: [], unitConfirmed: true }), false);
  assert.equal(hasImportInput({ ...wizard, files: [{ ...wizard.files[0], file: new File(['wrong'], file.name) }] }), false);
});
test('empty and renamed non-ZIP files fail selection before upload', async () => {
  await assert.rejects(inspectPackageInput(new File([], 'empty.zip')), /不完整/);
  await assert.rejects(inspectPackageInput(new File(['not a zip'.repeat(6)], 'renamed.zip')), /标准ZIP/);
  await assert.rejects(inspectPackageInput(new File(['payload'], 'source.obj')), /ZIP/);
});

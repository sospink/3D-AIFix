import { STANDARD_MODEL_UPLOAD_BYTES } from '../../domain/modelInputLimits';
import type { ImportWizardState } from '../../types';

export const PACKAGE_INPUT_GUIDANCE = 'ZIP内仅放一个三角化OBJ、其MTL与引用的PNG/JPEG贴图；使用相对路径，不含加密文件、嵌套压缩包或外部链接。';

/** A package is not browser-parsed geometry. The server validates and normalizes it. */
export async function inspectPackageInput(file: File): Promise<NonNullable<ImportWizardState['packageInput']>> {
  if (!/\.zip$/i.test(file.name)) throw new Error('请选择ZIP模型资源包。');
  if (file.size < 22) throw new Error('ZIP资源包为空或不完整。');
  if (file.size > STANDARD_MODEL_UPLOAD_BYTES) throw new Error('ZIP压缩文件不得超过200 MiB。');
  const signature = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (signature[0] !== 0x50 || signature[1] !== 0x4b || signature[2] !== 3 || signature[3] !== 4) {
    throw new Error('文件不是含资源条目的标准ZIP，请重新打包OBJ、MTL和贴图。');
  }
  return { fileName: file.name, sizeBytes: file.size, kind: 'OBJ_ZIP' };
}

export function hasImportInput(wizard: ImportWizardState): boolean {
  const packageInput = wizard.packageInput ?? wizard.deferredModel;
  return !!wizard.parsedModel || !!packageInput && wizard.files.some(item =>
    item.role === '主模型' && item.status === 'ready' && item.file?.name === packageInput.fileName
    && item.file?.size === packageInput.sizeBytes);
}

import type { AssetVersion } from '../features/production/types';
import { randomUuid } from '../shared/runtime/browserCrypto';
import type { WorkingVersionDraft, WorkingVersionOperation, WorkingVersionRequest } from '../features/studio/workingVersionTypes';

export const WORKING_OPERATION_LABELS: Record<WorkingVersionOperation, string> = {
  CONTINUE_REPAIR: '继续修复其他缺损', RESTORE_INPUT: '从历史版本建立新输入', PREPROCESS: '受控预处理',
};
/** Explicit conflict recovery changes the request identity, while plain retry keeps it. */
export function rebaseWorkingVersionDraft(draft: WorkingVersionDraft, currentVersionId: string): WorkingVersionDraft {
  if (!currentVersionId) throw new Error('尚未读取到最新输入版本，不能重新确认提交。');
  return { ...draft, expectedCurrentVersionId: currentVersionId, requestId: randomUuid() };
}
export function workingSourceEligible(version: AssetVersion, operation: WorkingVersionOperation): boolean {
  const validCandidate = version.kind === 'CANDIDATE' && ['READY', 'ADOPTED'].includes(version.status)
    && version.quality?.checksPassed === true;
  if (operation === 'CONTINUE_REPAIR') return validCandidate;
  if (operation === 'PREPROCESS' && validCandidate) return true;
  return version.status === 'READY' && (version.kind === 'SOURCE' || version.kind === 'CANONICAL');
}
export function workingVersionRequest(draft: WorkingVersionDraft, versions: AssetVersion[]): WorkingVersionRequest {
  const source = versions.find(item => item.id === draft.sourceVersionId);
  if (!source || !workingSourceEligible(source, draft.operation)) throw new Error('请选择适用于本次操作的模型版本。');
  if (!draft.expectedCurrentVersionId) throw new Error('未读取当前版本，不能建立派生输入。');
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(draft.requestId)) throw new Error('本次提交标识无效，请关闭后重新打开。');
  const result: WorkingVersionRequest = {
    sourceVersionId: source.id, expectedCurrentVersionId: draft.expectedCurrentVersionId,
    operation: draft.operation, requestId: draft.requestId,
  };
  if (draft.operation !== 'PREPROCESS') return result;
  const iterations = Number(draft.smoothingIterations), lambda = Number(draft.smoothingLambda);
  if (!draft.smoothingIterations.trim() || !Number.isInteger(iterations) || iterations < 0 || iterations > 5) {
    throw new Error('平滑迭代次数必须是0至5的整数。');
  }
  if (!draft.smoothingLambda.trim() || !Number.isFinite(lambda) || lambda < 0 || lambda > .5) {
    throw new Error('平滑强度必须在0至0.5之间。');
  }
  const targetFaces = draft.targetFaces.trim() ? Number(draft.targetFaces) : undefined;
  const denoise = Number(draft.denoiseIterations ?? '0');
  const budget = Number(draft.maxDisplacementMm ?? '.2');
  const angle = Number(draft.featureAngleDegrees ?? '35');
  const rotation = [draft.rotationX ?? '0', draft.rotationY ?? '0', draft.rotationZ ?? '0'];
  if (!Number.isInteger(denoise) || denoise < 0 || denoise > 5 || draft.denoiseIterations === '') {
    throw new Error('保边降噪次数必须是0至5的整数。');
  }
  if (![budget, angle].every(Number.isFinite) || budget < .001 || budget > 2 || angle < 10 || angle > 80
    || draft.maxDisplacementMm === '' || draft.featureAngleDegrees === '') {
    throw new Error('降噪位移上限为0.001至2mm，锐边保护角为10至80度。');
  }
  if (rotation.some(value => !value.trim() || !Number.isFinite(Number(value)) || Math.abs(Number(value)) > 180)) {
    throw new Error('轴向调整需填写X/Y/Z三个角度，范围为-180至180度。');
  }
  if (targetFaces !== undefined && (!Number.isInteger(targetFaces) || targetFaces < 4 || targetFaces > 500_000)) {
    throw new Error('目标面数必须是4至500000的整数；留空表示不简化。');
  }
  if (targetFaces !== undefined && source.analysis && targetFaces >= source.analysis.faceCount) {
    throw new Error('目标面数应小于当前输入面数；无需简化时请留空。');
  }
  if (!draft.keepLargestComponent && !draft.repairWinding && !iterations && !denoise
    && rotation.every(value => Number(value) === 0) && targetFaces === undefined) {
    throw new Error('请至少选择一项预处理操作。');
  }
  return { ...result, preprocessing: {
    keepLargestComponent: draft.keepLargestComponent, repairWinding: draft.repairWinding,
    smoothingIterations: iterations, smoothingLambda: lambda, ...(targetFaces === undefined ? {} : { targetFaces }),
    ...(denoise ? { denoiseIterations: denoise, maxDisplacementMm: budget, featureAngleDegrees: angle } : {}),
    ...(rotation.some(value => Number(value) !== 0) ? { rotationDegrees: rotation.map(Number) } : {}),
  } };
}

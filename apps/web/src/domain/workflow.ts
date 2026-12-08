import type { Asset, ImportWizardState, RepairRun, ScreenId } from '../types';

export function planFingerprint(asset: Asset): string {
  return JSON.stringify([
    asset.version, asset.repairGoal, asset.protectRetained,
    asset.preserveOpeningAndBase, asset.boundaryTag,
    asset.references ?? [],
  ]);
}

export function isPlanCurrent(asset: Asset): boolean {
  return Boolean(asset.planSnapshot && asset.planSnapshot === planFingerprint(asset));
}

export function canExecute(asset: Asset): boolean {
  return !asset.localModelId && isPlanCurrent(asset) &&
    asset.assumptionConfirmed === true && asset.boundaryTag === 'pending_repair';
}

export function canReview(asset: Asset): boolean {
  return Boolean(asset.candidateReady &&
    asset.candidateInputVersion === asset.version &&
    asset.candidatePlanSnapshot === asset.planSnapshot &&
    isPlanCurrent(asset));
}

export function canAdopt(asset: Asset): boolean {
  return canReview(asset) && !asset.demoFailure && asset.status !== 'rejected' && !asset.isArchived;
}

export function completeDemoRun(asset: Asset, run: RepairRun): Asset | null {
  if (run.status !== 'running' || !run.isDemo || run.assetId !== asset.id ||
      run.inputVersion !== asset.version || !canExecute(asset) ||
      run.planSnapshot !== asset.planSnapshot) return null;
  return {
    ...asset, candidateReady: true,
    candidateInputVersion: run.inputVersion,
    candidatePlanSnapshot: run.planSnapshot,
    status: asset.demoFailure ? 'rejected' : 'review_pending',
    statusLabel: asset.demoFailure ? '示例反例已驳回' : '示例候选就绪 · 待评审',
    actionLabel: '对比评审', targetScreen: 's10',
  };
}

/** Raw file coordinates → canonical millimetres, once, shared by preview and creation. */
export function normalizedBounds(
  bounds: { x: number; y: number; z: number },
  unit: ImportWizardState['unit'],
  axis: ImportWizardState['upAxis'],
) {
  const scale = unit === 'mm' ? 1 : unit === 'cm' ? 10 : 1000;
  return {
    x: bounds.x * scale,
    y: (axis === 'Z-Up' ? bounds.z : bounds.y) * scale,
    z: (axis === 'Z-Up' ? bounds.y : bounds.z) * scale,
  };
}

export function canCreateAsset(wizard: ImportWizardState): boolean {
  const packageReady = wizard.packageInput?.kind === 'OBJ_ZIP' && wizard.files.some(file =>
    file.file?.name === wizard.packageInput?.fileName && file.file?.size === wizard.packageInput?.sizeBytes);
  return Boolean((wizard.parsedModel || packageReady) && wizard.unitConfirmed &&
    wizard.assetName.trim() &&
    wizard.files.some((f) => f.role === '主模型' && f.file?.size && f.status === 'ready'));
}

export const SCREENS: ScreenId[] = [
  's01', 's02', 's04', 's05-1', 's05-2', 's05-3', 's05-4',
  's07', 's08', 's09', 's10', 's13', 's14', 's15', 's17',
];
export function readRoute(search: string) {
  const params = new URLSearchParams(search);
  const value = params.get('screen') as ScreenId;
  return { screen: SCREENS.includes(value) ? value : 's08' as ScreenId,
    assetId: params.get('asset'), runId: params.get('run') };
}

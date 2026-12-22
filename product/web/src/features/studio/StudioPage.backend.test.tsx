import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { StudioPage, type StudioBackendBinding, type StudioSessionState } from './StudioPage';
import { ComparePage, type CompareBackendBinding } from '../review/ComparePage';
import { INITIAL_ASSETS } from '../../test-fixtures/workbench';
import type { Asset, RepairRun } from '../../types';
import { PlatformStatusContext } from '../platform/PlatformStatusProvider';
import type { AssemblyBinding } from './PresetAssemblyPanel';

const noop = () => undefined;
const asset: Asset = { ...INITIAL_ASSETS[0], id: 'server-mesh-1', displayTitle: '实际上传网格',
  sourceType: '本地导入', references: [], edgeCount: 4, boundaryId: 'B001',
  version: 'actual-v2', candidateVersion: 'actual-v3', planId: 'actual-plan',
  isArchived: false, status: 'review_pending', planAssumption: '仅处理确认过的边界',
};
const session: StudioSessionState = { interactionMode: 'orbit', wireframeEnabled: false,
  patchOnly: false, patchOpacityPct: 80, measureEnabled: false, selectedRegion: null,
  stage: 'plan', versionTrack: 'v02', agentPanelOpen: true, planStale: false,
};
const run: RepairRun = { id: 'actual-task', assetId: asset.id, assetTitle: asset.displayTitle,
  planId: 'actual-plan', inputVersion: 'actual-v2', candidateFile: '', executionLocation: 'CPU',
  elapsedSeconds: 0, status: 'completed', stages: [],
};
function binding(): StudioBackendBinding {
  return {
    renderViewport: () => <div data-testid="authorized-geometry-slot" />,
    statusLabel: '分析完成', currentVersionKind: 'CANONICAL', selectedVersionId: 'actual-v2',
    versions: [{ id: 'actual-v2', label: '工作版本 actual-v2', sublabel: '就绪', sublabelClass: '' }],
    onSelectVersion: noop, analysis: null, boundaryId: '', onBoundaryChange: noop,
    goal: '仅补选定边界', onGoalChange: noop, draft: null, planStatus: '', planError: '',
    actionError: '', planning: false, busy: false, canOperate: true, hasActiveTask: false,
    analysisRunning: false, hasCandidate: false, hasPatch: false, confirmed: false,
    onConfirmedChange: noop, symmetryConfirmed: false, onSymmetryConfirmedChange: noop,
    planeNormal: 'X+', onPlaneNormalChange: noop, planeOffset: '0', onPlaneOffsetChange: noop,
    onAnalyze: noop, onGenerate: noop, onExecute: noop, onSaveGoal: noop, onOpenCompare: noop,
    onOpenFiles: noop, onOpenAnalysis: noop, tasks: [], onCancelTask: noop, quality: null,
    inputVersionId: 'actual-v2', onFocusCurrent: noop, projectAssetCount: 1,
  };
}
function studio(backend: StudioBackendBinding, presetMode = false) {
  return renderToStaticMarkup(<PlatformStatusContext.Provider value={{ data: {
    api: 'UP', database: 'UP', storage: 'UP', worker: 'UP', harness: 'UP', mode: 'PILOT',
    repairAvailable: true, presetMode,
  }, error: null }}><StudioPage asset={asset} assets={[asset]} run={run} session={session}
    backend={backend} compactHeight={false} narrowWidth={false} onUpdateSession={noop}
    onSelectAsset={noop} onSelectProject={noop} onNavigate={noop} onUpdateAsset={noop}
    onStartRun={noop} onCancelRun={noop} onCompleteRunNow={noop} onOpenReport={noop}
    onOpenArchiveConfirm={noop} onRejectCandidate={noop} sharedCameraPose={null} onSharedCameraChange={noop} /></PlatformStatusContext.Provider>);
}
test('preset assembly is scoped to the current editable input and an available matching scan', () => {
  const assembly: AssemblyBinding = {
    fragments: [{ assetId: 'hand', name: '独立前臂' }], selected: 'hand', choose: noop,
    submit: noop, reload: noop, busy: false, blocked: false,
  };
  const setup = { ...binding(), assembly };
  assert.doesNotMatch(studio(setup), /预置演示|使用预置配准/);
  assert.doesNotMatch(studio(binding(), true), /使用预置配准/);
  assert.doesNotMatch(studio({ ...setup, readOnlyReason: '只读' }, true), /使用预置配准/);
  assert.doesNotMatch(studio({ ...setup, canOperate: false }, true), /使用预置配准/);
  const offline = studio(setup, true);
  assert.match(offline, /预置演示/);
  assert.match(offline, /使用预置配准/);
  assert.match(offline, /独立前臂/);
  assert.doesNotMatch(offline, /Agent 识别并补全|开始真实网格分析/);
  const missing = studio({ ...setup, assembly: { ...assembly, fragments: [] } }, true);
  assert.match(missing, /未找到匹配分件/);
  assert.doesNotMatch(missing, /使用预置配准|Agent 识别并补全|开始真实网格分析/);
  const builtin = studio({ ...setup, assembly: { ...assembly, fragments: [], builtinReference: true } }, true);
  assert.match(builtin, /无需再上传分件/);
  assert.match(builtin, /Agent 识别并补全/);
  assert.doesNotMatch(builtin, /使用预置配准|未找到匹配分件|刷新分件/);
  const checking = studio({ ...binding(), assemblyChecking: true }, true);
  assert.match(checking, /正在核对扫描分件/);
  assert.doesNotMatch(checking, /使用预置配准|Agent 识别并补全|开始真实网格分析/);
});
test('production binding retains the original studio dock/panel/rail without demo geometry assertions', () => {
  const html = studio(binding());
  assert.match(html, /authorized-geometry-slot/);
  assert.match(html, /floating-agent-panel/);
  assert.match(html, /三维视口工具栏/);
  assert.match(html, /模型版本轨道/);
  assert.match(html, /开始真实网格分析/);
  for (const fake of ['确认并演示执行', 'miniStoneGrad', '排除开口 O-01', '边界 90 → 0', '本地计算 · 无云端费用']) {
    assert.ok(!html.includes(fake), `production studio must not render ${fake}`);
  }
});
test('a historical read-only view offers return-to-input rather than another version execution', () => {
  const html = studio({ ...binding(), readOnlyReason: '当前版本只读', canOperate: false });
  assert.match(html, /当前版本只读/);
  assert.match(html, /切回当前输入版本/);
  assert.ok(!html.includes('确认方案并执行'));
});
test('archived project studio preserves historical template evidence while removing all template write and execution actions', () => {
  const backend = binding();
  backend.canOperate = false;
  backend.projectReadOnlyReason = '项目已归档，内容只读';
  backend.templates = { applied: { id: 't', name: '新名称', revision: 9 },
    snapshot: { id: 't', projectId: 'p', revision: 2, name: '当时名称', description: '', goal: '旧文字起点', constraints: '', enabled: true, source: 'PROJECT_TEMPLATE' },
    readOnly: true, busy: false, canSave: false, onApply: noop, onSave: noop, onClear: noop };
  const html = studio(backend);
  assert.match(html, /项目已归档，内容只读/);
  assert.match(html, /当时方案模板：当时名称/);
  assert.match(html, /r2/);
  assert.doesNotMatch(html, /新名称|应用模板|保存为模板|确认方案并执行/);
  assert.match(html, /id="repair-goal-input"[^>]*disabled/);
});
test('the original comparison controls consume actual candidate/evidence state without phantom B or reviewer', () => {
  const backend: CompareBackendBinding = {
    renderViewport: context => <div data-testid={`actual-${context.side}`} />,
    candidates: [{ id: 'actual-v3', label: '候选 actual-v3', method: '平面局部补洞' }],
    selectedCandidateId: 'actual-v3', onSelectCandidate: noop, candidateAvailable: true,
    quality: null, reviewerName: '实际账号', canDecide: false, canAdopt: false,
    busy: false, comment: '', onCommentChange: noop, onAdopt: noop, onReject: noop,
    onArchives: noop, error: '',
  };
  const html = renderToStaticMarkup(<ComparePage asset={asset} backend={backend}
    onNavigate={noop} onUpdateAsset={noop} onOpenReport={noop} onOpenArchiveConfirm={noop}
    onRejectCandidate={noop} sharedCameraPose={null} onSharedCameraChange={noop} />);
  for (const expected of ['actual-input', 'actual-candidate', '同步相机', '叠加', '尚无已发布的候选质量报告', '实际账号']) assert.ok(html.includes(expected));
  for (const fake of ['候选 B', '张评审', '（示例值）', '非实际文件']) assert.ok(!html.includes(fake));
});

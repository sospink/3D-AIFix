import React, { useState, type CSSProperties } from 'react';
import { AppIcon } from '../../components/AppIcon';
import { OrientationGizmo } from '../../components/OrientationGizmo';
import { SlidingTabs } from '../../components/SlidingTabs';
import { SpatialViewport3D } from '../../components/SpatialViewport3D';
import { CameraPose } from '../../three/viewportMath';
import { Asset, ScreenId } from '../../types';
import { canAdopt, canReview } from '../../domain/workflow';
import type { QualityReport } from '../production/types';
import { ActualQualityEvidence } from '../studio/StudioPage';
import { RepairParameterEvidence } from '../studio/RepairParameterEvidence';

export interface CompareViewportContext {
  side: 'input' | 'candidate' | 'overlay';
  wireframe: boolean; patchOnly: boolean; patchOpacity: number;
  camera: CameraPose | null; cameraSource: string; resetSignal: number;
  onCamera: (pose: CameraPose, source: string) => void;
  onQuaternion: (value: [number, number, number, number]) => void;
}
export interface CompareBackendBinding {
  referenceComparison?: boolean;
  candidatePager?: React.ReactNode;
  executionParameters?: import('../production/types').RepairPlan | null;
  renderViewport: (context: CompareViewportContext) => React.ReactNode;
  candidates: { id: string; label: string; method: string }[];
  selectedCandidateId: string;
  onSelectCandidate: (id: string) => void;
  candidateAvailable: boolean;
  quality: QualityReport | null;
  decision?: 'ADOPT' | 'REJECT';
  reviewerName: string;
  canDecide: boolean;
  canAdopt: boolean;
  busy: boolean;
  comment: string;
  onCommentChange: (comment: string) => void;
  onAdopt: () => void;
  onReject: () => void;
  onArchives: () => void;
  error: string;
  readOnlyReason?: string;
}

interface ComparePageProps {
  backend?: CompareBackendBinding;
  asset: Asset;
  onNavigate: (screen: ScreenId) => void;
  onUpdateAsset: (assetId: string, patch: Partial<Asset>) => void;
  onOpenReport: () => void;
  onOpenArchiveConfirm: () => void;
  onRejectCandidate: (assetId: string, comment: string) => void;
  sharedCameraPose: CameraPose | null;
  onSharedCameraChange: (pose: CameraPose) => void;
}

export const ComparePage: React.FC<ComparePageProps> = ({
  asset,
  onNavigate,
  onUpdateAsset,
  onOpenReport,
  onOpenArchiveConfirm,
  onRejectCandidate,
  sharedCameraPose,
  onSharedCameraChange,
  backend,
}) => {
  const [compareLayout, setCompareLayout] = useState<'side-by-side' | 'overlay'>('side-by-side');
  const [renderMode, setRenderMode] = useState<'material' | 'wireframe'>('material');
  const [patchOnly, setPatchOnly] = useState(false);
  const [patchOpacityPct, setPatchOpacityPct] = useState(85);
  const [syncCamera, setSyncCamera] = useState(true);
  const [syncedPose, setSyncedPose] = useState<CameraPose | null>(sharedCameraPose);
  const [syncSource, setSyncSource] = useState<string>('');
  const [resetSignal, setResetSignal] = useState(0);
  const [gizmoQuat, setGizmoQuat] = useState<[number, number, number, number]>([0, 0, 0, 1]);
  const [selectedCandidate, setSelectedCandidate] = useState<'A' | 'B'>('A');
  const [mobileVersion, setMobileVersion] = useState<'input' | 'candidate'>('candidate');

  const handleViewportPoseChange = (pose: CameraPose, sourceId: string) => {
    onSharedCameraChange(pose);
    if (syncCamera) {
      setSyncSource(sourceId);
      setSyncedPose(pose);
    }
  };

  if (backend ? !backend.candidateAvailable : !canReview(asset)) return <div className="p-xl text-body">当前输入尚无可评审候选。<button onClick={() => onNavigate('s08')} className="ml-md text-primary">返回工作台</button></div>;
  const meshCleanup = backend?.quality?.strategy === 'topology_cleanup_v1';
  const actualViewport = (side: CompareViewportContext['side']) => backend?.renderViewport({
    side, wireframe: renderMode === 'wireframe', patchOnly: !meshCleanup && patchOnly, patchOpacity: patchOpacityPct / 100,
    camera: syncCamera ? syncedPose : null, cameraSource: syncSource, resetSignal,
    onCamera: handleViewportPoseChange, onQuaternion: setGizmoQuat,
  });
  return (
    <div className="flex-1 min-h-0 overflow-hidden flex flex-col bg-background">
      <div className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
        <header className="compare-header h-[52px] shrink-0 bg-surface border-b border-border-subtle px-lg flex items-center justify-between gap-md">
          <div className="flex items-center gap-sm min-w-0">
            <span className="font-label text-label text-text-muted whitespace-nowrap">RE:FORM</span>
            <span className="text-border-control">/</span>
            <h1 className="font-heading text-workspace-title text-text-primary truncate">
              {asset.displayTitle}
            </h1>
            <span className="font-technical text-caption text-text-secondary whitespace-nowrap shrink-0">
              {backend?.referenceComparison ? '· 缺臂原件 ↔ 修复结果' : `· 输入 ${asset.version} ↔ 候选 A (${asset.candidateVersion})`}
            </span>
            <span
              className={`inline-flex items-center gap-xs font-caption text-caption whitespace-nowrap shrink-0 ${
                asset.status === 'rejected' ? 'text-error' : backend && !asset.isArchived ? 'text-warning' : 'text-success'
              }`}
            >
              <AppIcon name={asset.status === 'rejected' ? 'cancel' : backend && !asset.isArchived ? 'hourglass_empty' : 'check_circle'} size={14} />
              <span>
                {asset.status === 'rejected'
                  ? '形状判定已驳回'
                  : asset.isArchived
                  ? '已采用并归档'
                  : backend ? '真实候选 · 待评审' : '示例候选 · 待评审'}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-sm shrink-0">
            <SlidingTabs
              ariaLabel="工作流页面切换"
              size="sm"
              fullWidth={false}
              showAmberDot={false}
              value="s10"
              onChange={(next) => { if (next !== 's10') onNavigate(next); }}
              items={[
                { id: 's08', label: '方案工作台' },
                { id: 's09', label: '执行详情' },
                { id: 's10', label: '候选评审' },
              ]}
            />
          </div>
        </header>

        <div className="compare-body flex-1 min-h-0 flex overflow-hidden">
          {/* Synchronized Dual 3D Viewports */}
          <main className="flex-1 min-w-0 bg-background flex flex-col min-h-0 overflow-hidden">
            {/* Compact Comparison Controls Bar */}
            <div className="h-[44px] shrink-0 bg-surface border-b border-border-subtle px-lg flex items-center justify-between gap-md overflow-x-auto">
              <div className="flex items-center gap-sm shrink-0">
                <div className="inline-flex items-center p-xs bg-background rounded-sm border border-border-subtle gap-xs">
                  <button
                    type="button"
                    onClick={() => setCompareLayout('side-by-side')}
                    className={`px-sm py-xs rounded-xs font-label text-caption transition-colors duration-state-change ${
                      compareLayout === 'side-by-side'
                        ? 'bg-surface-raised text-text-primary'
                        : 'text-text-muted hover:text-text-primary'
                    }`}
                  >
                    并排
                  </button>
                  <button
                    type="button"
                    disabled={meshCleanup}
                    title={meshCleanup ? '退化面清理通过并排视图比较' : undefined}
                    onClick={() => setCompareLayout('overlay')}
                    className={`px-sm py-xs rounded-xs font-label text-caption transition-colors duration-state-change ${
                      compareLayout === 'overlay'
                        ? 'bg-surface-raised text-text-primary'
                        : 'text-text-muted hover:text-text-primary'
                    }`}
                  >
                    叠加
                  </button>
                </div>
                <div className="inline-flex items-center p-xs bg-background rounded-sm border border-border-subtle gap-xs">
                  <button
                    type="button"
                    onClick={() => setRenderMode('material')}
                    className={`px-sm py-xs rounded-xs font-label text-caption transition-colors duration-state-change ${
                      renderMode === 'material'
                        ? 'bg-surface-raised text-text-primary'
                        : 'text-text-muted hover:text-text-primary'
                    }`}
                  >
                    实体
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenderMode('wireframe')}
                    className={`px-sm py-xs rounded-xs font-label text-caption transition-colors duration-state-change ${
                      renderMode === 'wireframe'
                        ? 'bg-surface-raised text-text-primary'
                        : 'text-text-muted hover:text-text-primary'
                    }`}
                  >
                    线框
                  </button>
                </div>
                {!meshCleanup && <><button
                  type="button"
                  onClick={() => setPatchOnly((v) => !v)}
                  className={`h-[30px] px-sm rounded-sm border font-label text-caption transition-colors duration-state-change ${
                    patchOnly
                      ? 'bg-primary-container border-primary text-primary'
                      : 'bg-background border-border-subtle text-text-secondary hover:text-text-primary'
                  }`}
                >
                  仅看补片
                </button>
                <div className="flex items-center gap-xs px-xs kin-geometry-key">
                  <span className="font-caption text-caption text-text-muted whitespace-nowrap">
                    补片透明度
                  </span>
                  <input
                    type="range"
                    min={15}
                    max={100}
                    value={patchOpacityPct}
                    onChange={(e) => setPatchOpacityPct(Number(e.target.value))}
                    aria-label="补片透明度"
                    style={{ '--range-pct': `${(((patchOpacityPct - 15) / 85) * 100).toFixed(1)}%` } as CSSProperties}
                    className="kin-range kin-range--patch w-[68px]"
                  />
                  <span className="font-technical text-caption text-[#EDB263] tabular-nums w-[34px]">
                    {patchOpacityPct}%
                  </span>
                </div></>}
              </div>

              <div className="flex items-center gap-sm shrink-0">
                <button
                  type="button"
                  onClick={() => setSyncCamera((v) => !v)}
                  className={`inline-flex items-center gap-xs px-sm py-xs rounded-sm border font-caption text-caption transition-colors duration-state-change ${
                    syncCamera
                      ? 'bg-primary-container border-primary/40 text-primary'
                      : 'bg-background border-border-subtle text-text-muted'
                  }`}
                >
                  <AppIcon name="link" size={13} />
                  <span>{syncCamera ? '同步相机：已开启' : '同步相机：已关闭'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setResetSignal((n) => n + 1)}
                  className="h-[30px] px-sm rounded-sm bg-surface-raised hover:bg-surface-hover border border-border-subtle text-text-secondary font-label text-caption"
                >
                  复位
                </button>
              </div>
            </div>

            <div className="md:hidden flex gap-sm px-md py-xs bg-surface text-caption">
              <button aria-pressed={mobileVersion === 'input'} onClick={() => setMobileVersion('input')} className="px-md py-xs rounded-sm border border-border-control aria-pressed:border-primary aria-pressed:text-primary">{backend?.referenceComparison ? '缺臂原件' : `输入 ${asset.version}`}</button>
              <button aria-pressed={mobileVersion === 'candidate'} onClick={() => setMobileVersion('candidate')} className="px-md py-xs rounded-sm border border-border-control aria-pressed:border-primary aria-pressed:text-primary">{backend?.referenceComparison ? '修复结果' : `${backend ? '真实候选' : '示例候选'} ${asset.candidateVersion}`}</button>
            </div>
            {/* Dual Synchronized Real 3D Viewports or Overlay Mode */}
            {meshCleanup || compareLayout === 'side-by-side' ? (
              <div className="compare-grid flex-1 min-h-0 grid grid-cols-2 gap-[1px] bg-border-subtle">
                {/* Left: Input v02 (Damaged only, coral boundary) */}
                <section className={`${mobileVersion === 'input' ? '' : 'hidden md:block'} bg-[#15181A] relative overflow-hidden`}>
                  {backend ? actualViewport('input') : <SpatialViewport3D
                    assetId={asset.id}
                    showPatch={false}
                    showBoundary={true}
                    patchOpacity={0}
                    patchOnly={patchOnly}
                    wireframe={renderMode === 'wireframe'}
                    measureMode={false}
                    selectedRegion="R-01"
                    interactionMode="orbit"
                    resetSignal={resetSignal}
                    externalCameraPose={syncCamera ? syncedPose : null}
                    cameraSyncSourceId={syncSource}
                    viewportId="compare-left"
                    onCameraPoseChange={handleViewportPoseChange}
                    onQuaternionChange={setGizmoQuat}
                    testId="compare-left-3d"
                  />}
                  <div className="absolute top-md left-md z-10 px-sm py-xs rounded-sm bg-[#1C1F21]/90 border border-border-subtle font-technical text-caption text-text-primary pointer-events-none">
                    {backend?.referenceComparison ? '修复前 · 缺臂原件' : `输入版本 ${asset.version}（原始缺损）`}
                  </div>
                  <div className="absolute bottom-md left-md z-10 font-technical text-caption text-text-muted tabular-nums pointer-events-none">
                    {backend?.referenceComparison ? '原始扫描 · 画面左侧缺少前臂' : `问题边界: ${asset.edgeCount} 条边 · ${asset.bbox.x.toFixed(1)} × ${asset.bbox.y.toFixed(1)} mm`}
                  </div>
                </section>

                {/* Right: Candidate v03 (Warm gray + amber patch) */}
                <section className={`${mobileVersion === 'candidate' ? '' : 'hidden md:block'} bg-[#15181A] relative overflow-hidden`}>
                  {backend ? actualViewport('candidate') : <SpatialViewport3D
                    assetId={asset.id}
                    showPatch={true}
                    showBoundary={true}
                    patchOpacity={patchOpacityPct / 100}
                    patchOnly={patchOnly}
                    wireframe={renderMode === 'wireframe'}
                    measureMode={false}
                    selectedRegion="R-01"
                    interactionMode="orbit"
                    resetSignal={resetSignal}
                    externalCameraPose={syncCamera ? syncedPose : null}
                    cameraSyncSourceId={syncSource}
                    viewportId="compare-right"
                    onCameraPoseChange={handleViewportPoseChange}
                    onQuaternionChange={setGizmoQuat}
                    testId="compare-right-3d"
                  />}
                  <div className="absolute top-md left-md z-10 px-sm py-xs rounded-sm bg-primary-container/90 border border-primary text-primary font-technical text-caption pointer-events-none">
                    {backend?.referenceComparison ? '修复后 · 前臂归位' : `${backend ? '真实候选' : '示例候选 A'} · ${asset.candidateVersion}`}{!backend && '（非实际文件）'}
                  </div>
                  <div className="absolute bottom-md left-md z-10 font-technical text-caption text-text-muted tabular-nums pointer-events-none">
                    {backend?.referenceComparison ? '实扫参考 · 本地补缝' : backend ? '实际计算产物 · 同相机同比例 · 质量见报告' : '演示造型 · 同相机同比例对比 · 未执行检查'}
                  </div>
                  <div className="absolute bottom-md right-md z-10">
                    <OrientationGizmo
                      quaternion={gizmoQuat}
                      onSnapPreset={() => setResetSignal((n) => n + 1)}
                    />
                  </div>
                </section>
              </div>
            ) : (
              <section className="flex-1 bg-[#15181A] relative overflow-hidden">
                {backend ? actualViewport('overlay') : <SpatialViewport3D
                  assetId={asset.id}
                  showPatch={true}
                  showBoundary={true}
                  patchOpacity={patchOpacityPct / 100}
                  patchOnly={patchOnly}
                  wireframe={renderMode === 'wireframe'}
                  measureMode={false}
                  selectedRegion="R-01"
                  interactionMode="orbit"
                  resetSignal={resetSignal}
                  externalCameraPose={syncedPose}
                  viewportId="compare-overlay"
                  onCameraPoseChange={handleViewportPoseChange}
                  onQuaternionChange={setGizmoQuat}
                  testId="compare-overlay-3d"
                />}
                <div className="absolute top-md left-md z-10 px-sm py-xs rounded-sm bg-primary-container/90 border border-primary text-primary font-technical text-caption pointer-events-none">
                  {backend?.referenceComparison ? '前臂试拼网格 + 本次新增补片' : `叠加对比视图：输入 ${asset.version} + 候选 A (${asset.candidateVersion})`}
                </div>
                <div className="absolute bottom-md left-md z-10 font-technical text-caption text-text-muted tabular-nums pointer-events-none">
                  边界边: {asset.edgeCount} → {backend ? backend.quality?.after.boundaryEdgeCount ?? '—' : 0} · 补片透明度 {patchOpacityPct}%
                </div>
                <div className="absolute bottom-md right-md z-10">
                  <OrientationGizmo
                    quaternion={gizmoQuat}
                    onSnapPreset={() => setResetSignal((n) => n + 1)}
                  />
                </div>
              </section>
            )}
          </main>

          {/* Independent 348px Right Decision & Evidence Panel */}
          <aside className="compare-panel w-[348px] shrink-0 bg-surface border-l border-border-subtle flex flex-col min-h-0">
            <div className="p-md border-b border-border-subtle shrink-0 flex items-center justify-between">
              <h2 className="font-heading text-heading text-text-primary">候选评审与决定</h2>
              <button
                type="button"
                onClick={onOpenReport}
                className="text-label font-label text-primary hover:underline"
              >
                查看完整报告
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-md flex flex-col gap-md">
              {backend?.referenceComparison && <p className="text-caption text-text-secondary">前臂来自这尊陶俑的独立扫描。补片和质量数据以试拼后的工作网格为基准。</p>}
              {backend ? <div className="flex flex-wrap items-center gap-sm">{backend.candidates.map(item => <button key={item.id} type="button"
                onClick={() => backend.onSelectCandidate(item.id)} aria-pressed={backend.selectedCandidateId === item.id}
                className={`flex-1 min-w-[120px] p-sm rounded-sm text-left transition-colors duration-state-change ${backend.selectedCandidateId === item.id ? 'bg-primary-container border border-primary' : 'bg-background border border-border-subtle'}`}>
                <div className="font-technical text-technical text-primary">{item.label}</div><div className="font-caption text-caption text-text-secondary">{item.method}</div>
              </button>)}{backend.candidatePager}</div> : <div className="flex items-center gap-sm">
                <button
                  type="button"
                  onClick={() => setSelectedCandidate('A')}
                  className={`flex-1 p-sm rounded-sm text-left transition-colors duration-state-change ${
                    selectedCandidate === 'A'
                      ? 'bg-primary-container border border-primary'
                      : 'bg-background border border-border-subtle'
                  }`}
                >
                  <div className="font-technical text-technical text-primary">
                    候选 A · {asset.candidateVersion}
                  </div>
                  <div className="font-caption text-caption text-text-secondary">
                    {asset.methodName}
                  </div>
                </button>
                <button
                  type="button"
                  disabled
                  className="flex-1 p-sm rounded-sm bg-background border border-border-subtle text-left cursor-not-allowed"
                >
                  <div className="font-technical text-technical text-text-muted">候选 B</div>
                  <div className="font-caption text-caption text-text-muted">尚未生成</div>
                </button>
              </div>}

              {backend ? <><ActualQualityEvidence quality={backend.quality} /><RepairParameterEvidence approved parameters={backend.executionParameters?.approvedParameters} options={backend.executionParameters?.autoRecognition?.options} strategy={backend.executionParameters?.draft?.strategy} /></> : <div className="p-md rounded-sm bg-background border border-border-subtle flex flex-col gap-xs">
                <span className="font-label text-label text-text-secondary">
                  检查摘要 · 报告 {asset.reportId}
                </span>

                <div className="flex items-center justify-between">
                  <span className="font-caption text-caption text-text-muted">拓扑边界</span>
                  <span
                    className={`font-technical text-technical tabular-nums ${
                      asset.status === 'rejected' ? 'text-warning' : 'text-success'
                    }`}
                  >
                    {asset.edgeCount} → 0（示例值）
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-caption text-caption text-text-muted">保留区与开口</span>
                  <span className="font-caption text-caption text-success">
                    待实算验证
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-caption text-caption text-text-muted">真实形状误差</span>
                  <span className="font-caption text-caption text-text-muted">
                    {asset.id === 'CONTROL-004'
                      ? 'P95 约 4.45 mm（超限）'
                      : '无法计算：无完整参照'}
                  </span>
                </div>
                <div className="pt-xs border-t border-border-subtle">
                  <p className="font-caption text-caption text-warning">
                    几何检查完成；形状合理性仍需人员判断。
                  </p>
                </div>
              </div>}

              <div className="p-md rounded-sm bg-background border border-border-subtle flex flex-col gap-xs">
                <span className="font-caption text-caption text-text-muted">方案依据与前提</span>
                <p className="font-caption text-caption text-text-secondary leading-relaxed">
                  来自方案 {asset.planId}：{asset.planAssumption}
                </p>
              </div>

              <div className="flex flex-col gap-xs">
                <label className="font-label text-label text-text-secondary">
                  评审意见（绑定候选 {asset.candidateVersion}）
                </label>
                <textarea
                  rows={3}
                  value={backend?.comment ?? asset.reviewerComment}
                  disabled={backend ? !backend.canDecide || backend.busy || !!backend.decision : false}
                  onChange={(e) =>
                    backend ? backend.onCommentChange(e.target.value) : onUpdateAsset(asset.id, { reviewerComment: e.target.value })
                  }
                  placeholder="记录采用依据、例外情况或退回修改要求（必填）..."
                  className="w-full p-sm bg-background text-text-primary placeholder:text-text-muted border border-border-control rounded-sm font-body text-label focus:border-primary"
                />
              </div>
              {backend?.error && <p role="alert" className="p-sm border border-error/40 rounded-sm text-error text-caption">{backend.error}</p>}
              {backend && !backend.canDecide && <p className="text-caption text-warning">{backend.readOnlyReason || '当前角色仅可查看；评审员、项目所有者或管理员才能采用与驳回。'}</p>}
              {backend?.decision && <p className="text-caption text-success">{backend.decision === 'ADOPT' ? '该候选已采用并形成不可变归档。' : '该候选已驳回，原始资料与历史记录仍保留。'}</p>}
            </div>

            <div className="p-md border-t border-border-subtle bg-surface flex flex-col gap-sm shrink-0">
              <div className="font-caption text-caption text-text-muted">
                当前将采用：
                <span className="text-text-primary font-technical">
                  候选 A · {asset.candidateVersion}
                </span>
                （{backend ? '当前账号' : '评审人'}：{backend?.reviewerName ?? '张评审'}）
              </div>
              <button
                type="button"
                disabled={backend ? backend.decision === 'ADOPT' ? false : !backend.canAdopt : !canAdopt(asset)}
                onClick={backend ? backend.decision === 'ADOPT' ? backend.onArchives : backend.onAdopt : onOpenArchiveConfirm}
                className="w-full h-[38px] px-md bg-primary hover:bg-primary-hover text-on-primary rounded-sm font-label text-label inline-flex items-center justify-center transition-colors duration-state-change disabled:opacity-40"
              >
                <span>{backend?.decision === 'ADOPT' ? '查看归档' : `采用候选 ${asset.candidateVersion}`}</span>
              </button>
              <div className="grid grid-cols-2 gap-sm">
                <button
                  type="button"
                  onClick={() => onNavigate('s08')}
                  className="h-[34px] px-sm bg-surface-raised hover:bg-surface-hover text-text-primary border border-border-subtle rounded-sm font-label text-label transition-colors duration-state-change"
                >
                  退回调整
                </button>
                <button
                  type="button"
                  disabled={backend ? !backend.canDecide || backend.busy || !!backend.decision || !backend.comment.trim() : false}
                  onClick={backend ? backend.onReject : () => onRejectCandidate(asset.id, asset.reviewerComment)}
                  className="h-[34px] px-sm bg-surface-raised hover:bg-surface-hover text-error border border-border-control rounded-sm font-label text-label transition-colors duration-state-change"
                >
                  驳回候选
                </button>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};

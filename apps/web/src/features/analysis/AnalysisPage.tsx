import React, { useState } from 'react';
import { CanvasLoading } from '../../components/CanvasLoading';
import { OrientationGizmo } from '../../components/OrientationGizmo';
import { SpatialViewport3D } from '../../components/SpatialViewport3D';
import { CameraPose } from '../../three/viewportMath';
import { Asset, BoundaryTag, ScreenId } from '../../types';
import type { MeshAnalysis } from '../production/types';
import { InputQualityPanel } from './InputQualityPanel';
import { automaticRepairBlocked, measuredBatch, supportsTopologyCleanup } from './analysisDiagnostics';
import { TaskFailureNotice } from '../production/TaskFailureNotice';

export interface ProductionAnalysisView {
  analysis?: MeshAnalysis | null;
  viewport: React.ReactNode;
  selectedBoundaryId?: string;
  onSelectBoundary: (id: string) => void;
  loading?: boolean;
  error?: string;
  failureCode?: string;
  canPlan: boolean;
  onPlan: () => void;
  onRetry?: () => void;
  onBack?: () => void;
  onOpenFiles?: () => void;
  versionLabel: string;
}

interface AnalysisPageProps {
  asset: Asset;
  onNavigate: (screen: ScreenId) => void;
  onUpdateAsset: (assetId: string, patch: Partial<Asset>) => void;
  sharedCameraPose: CameraPose | null;
  onSharedCameraChange: (pose: CameraPose) => void;
  production?: ProductionAnalysisView;
}

const BOUNDARY_TAG_LABEL: Record<BoundaryTag, string> = {
  pending_repair: '待修复',
  design_opening: '设计开口',
  pending_confirm: '待确认',
};
const ANALYSIS_WARNING_LABEL: Record<string, string> = {
  OPEN_BOUNDARY_IS_NOT_AUTOMATICALLY_A_DEFECT_CONFIRM_FUNCTIONAL_OPENINGS:
    '开放边界不一定是缺损。请核对需要补齐的部分，并保留杯口、设计孔等功能开口。',
  GEOMETRY_ONLY_PREVIEW_MATERIALS_NOT_PRESERVED:
    '当前工作版本仅包含几何，未保留原始材质与贴图。',
};

export const AnalysisPage: React.FC<AnalysisPageProps> = ({
  asset,
  onNavigate,
  onUpdateAsset,
  sharedCameraPose,
  onSharedCameraChange,
  production,
}) => {
  const [selectedRegion, setSelectedRegion] = useState<'R-01' | 'O-01' | 'F-01'>('R-01');
  const [resetSignal, setResetSignal] = useState(0);
  const [gizmoQuat, setGizmoQuat] = useState<[number, number, number, number]>([0, 0, 0, 1]);
  const [thicknessChecked, setThicknessChecked] = useState(false);

  const handleSetBoundaryTag = (tag: BoundaryTag) => {
    onUpdateAsset(asset.id, { boundaryTag: tag });
  };

  if (production) {
    const analysis = production.analysis;
    const selected = analysis?.boundaryLoops.find(loop => loop.id === production.selectedBoundaryId);
    const meshScope = supportsTopologyCleanup(analysis);
    const planDisabled = !production.canPlan || !analysis || !!production.loading || (!meshScope && !measuredBatch(analysis) && (!selected || automaticRepairBlocked(analysis)));
    return <div className="flex-1 min-h-0 overflow-y-auto flex flex-col bg-background">
      <header className="shrink-0 min-h-[52px] bg-surface border-b border-border-subtle px-lg py-sm flex flex-wrap items-center justify-between gap-md">
        <div className="min-w-0">{production.onBack && <button type="button" onClick={production.onBack} className="text-caption text-text-secondary hover:text-primary mb-xs">← 返回模型工作台</button>}<h1 className="text-workspace-title truncate">模型分析 · {asset.displayTitle || asset.name}</h1>
          <p className="text-caption text-text-secondary">实算网格分析 · 输入 {production.versionLabel}</p></div>
        <button disabled={planDisabled} onClick={production.onPlan} className="h-9 px-md btn-primary-craft rounded-sm text-label disabled:opacity-40">基于分析制定方案</button>
      </header>
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        <main className="flex-1 min-w-0 min-h-[340px] lg:min-h-[440px] bg-canvas relative overflow-hidden">
          {production.viewport}
          {production.loading && <CanvasLoading label="正在分析网格拓扑" />}
          <div className="absolute top-md left-md right-md z-10 pointer-events-none flex flex-wrap gap-sm text-caption">
            <span className="rounded-[10px] bg-[#18181a]/82 backdrop-blur-md border border-[#fcfcfc]/14 px-sm py-xs text-error">{selected ? `${selected.id} · ${selected.edgeCount} 条边` : meshScope ? '整网格 · 退化面清理' : '选择边界以检查；边界不等于缺损'}</span>
            {analysis && <span className="rounded-[10px] bg-[#18181a]/82 backdrop-blur-md border border-[#fcfcfc]/14 px-sm py-xs text-text-secondary">连通分量 {analysis.connectedComponents} · 非流形边 {analysis.nonManifoldEdgeCount}</span>}
          </div>
          {analysis && <div className="absolute bottom-md left-md z-10 bg-[#18181a]/82 backdrop-blur-md border border-[#fcfcfc]/12 rounded-[10px] px-sm py-xs text-caption text-text-muted pointer-events-none">
            <p>输入 {production.versionLabel} · {analysis.bounds.dimensions.map(n => n.toFixed(2)).join(' × ')} mm</p>
            <p>{analysis.faceCount.toLocaleString()} 三角面 · 绕序{analysis.consistentWinding ? '一致' : '不一致'}</p>
          </div>}
        </main>
        <aside className="w-full lg:w-[348px] shrink-0 bg-surface border-t lg:border-t-0 lg:border-l border-border-subtle flex flex-col min-h-0">
          <div className="p-lg border-b border-border-subtle"><h2 className="text-heading">边界与分析摘要</h2></div>
          <div className="flex-1 overflow-y-auto p-lg flex flex-col gap-md">
            {production.loading && <p role="status" className="text-body text-text-secondary">正在运行实际网格分析…</p>}
            {production.failureCode&&<TaskFailureNotice code={production.failureCode} title="模型分析未完成" onRecover={production.onOpenFiles} />}
            {production.error && <div role="alert" className="text-body text-error">{production.error}
              {production.onRetry && <button onClick={production.onRetry} className="block mt-sm text-primary underline">重新分析</button>}</div>}
            {!analysis && !production.loading && !production.error && <p className="text-body text-text-muted">当前版本还没有分析结果。</p>}
            {analysis && <>
              <p className="text-label text-text-secondary">检测结果 · {analysis.boundaryLoops.length} 个边界环</p>
              <InputQualityPanel analysis={analysis} boundary={selected} />
              {analysis.boundaryLoops.map(loop => <button key={loop.id} onClick={() => production.onSelectBoundary(loop.id)} aria-pressed={loop.id === production.selectedBoundaryId}
                className={`text-left p-md rounded-[12px] border flex flex-col gap-xs transition-[border-color,background-color,transform] duration-150 active:scale-[0.985] ${loop.id === production.selectedBoundaryId ? 'border-primary bg-primary-container shadow-[inset_3px_0_0_var(--kin-yellow,#e2e626)]' : 'border-border-subtle bg-background hover:bg-[#202024] hover:border-[#fcfcfc]/22'}`}>
                <span className="text-technical text-error">{loop.id} <span className="text-caption text-text-secondary">待人工判断</span></span>
                <span className="text-caption text-text-secondary">{loop.edgeCount} 条边 · 周长 {loop.perimeterMm.toFixed(2)} mm</span>
                <span className="text-caption text-text-muted">平面残差 {loop.planarityResidualMm.toFixed(4)} mm</span>
              </button>)}
              {!analysis.boundaryLoops.length && <p className="text-caption text-text-muted">未检测到可选边界环。不能据此推断外形完整或原貌正确。</p>}
              <dl className="p-md rounded-sm bg-background border border-border-subtle grid grid-cols-2 gap-sm text-caption">
                <dt className="text-text-muted">退化面</dt><dd>{analysis.degenerateFaceCount}</dd>
                <dt className="text-text-muted">边界边</dt><dd>{analysis.boundaryEdgeCount}</dd>
                <dt className="text-text-muted">水密</dt><dd>{analysis.watertight ? '是' : '否'}</dd>
                <dt className="text-text-muted">顶点</dt><dd>{analysis.vertexCount.toLocaleString()}</dd>
              </dl>
              <div className="p-md rounded-sm border border-border-subtle bg-surface-raised text-caption text-text-secondary">
                <p className="text-primary mb-xs">Agent 方案 · 待后续生成</p>
                <p>{meshScope ? '可为整网格制定退化面清理方案。确认后将保留有效面与顶点，并对导出模型复查。' : '先选择待处理边界，再说明修复目标。正常开口应保留；算法适用性和形状假设仍需人工确认。'}</p>
              </div>
              {analysis.warnings.map((warning, i) => <div key={`${i}-${warning}`} className="text-caption text-warning break-words">
                {ANALYSIS_WARNING_LABEL[warning] ? <p>{ANALYSIS_WARNING_LABEL[warning]}</p> :
                  <details><summary className="cursor-pointer">其他分析诊断 · 查看原始代码</summary><code className="block mt-xs break-all">{warning}</code></details>}
              </div>)}
              <p className="text-caption text-text-muted">壁厚、全局自交、可制造性与原貌误差：未检查。</p>
            </>}
          </div>
          <div className="p-lg border-t border-border-subtle">
            {!production.canPlan && <p className="text-caption text-warning mb-sm">当前上下文不可规划，请确认项目权限与当前输入版本。</p>}
            <button disabled={planDisabled} onClick={production.onPlan} className="w-full h-10 px-md btn-primary-craft rounded-sm text-label disabled:opacity-40">基于分析制定方案</button>
          </div>
        </aside>
      </div>
    </div>;
  }

  if (asset.localModelId) return (
    <div className="flex-1 min-h-0 flex flex-col bg-canvas">
      <header className="p-md flex flex-wrap gap-md justify-between border-b border-border-subtle">
        <div><h1 className="text-heading">{asset.displayTitle}</h1>
          <p className="text-caption text-text-secondary">已读取真实文件网格 · {asset.sourceType}（用户登记）</p></div>
        <button onClick={() => onNavigate('s08')} className="px-md py-sm rounded-sm btn-primary-craft">进入模型工作台</button>
      </header>
      <main className="flex-1 min-h-[180px] relative">
        <SpatialViewport3D assetId={asset.id} showPatch={false} showBoundary={false} patchOpacity={0}
          patchOnly={false} wireframe={false} measureMode={false} selectedRegion={null} interactionMode="orbit"
          viewportId="local-analysis" externalCameraPose={sharedCameraPose}
          onCameraPoseChange={(pose) => onSharedCameraChange(pose)} />
      </main>
      <div className="p-lg bg-surface border-t border-border-subtle flex flex-wrap gap-lg text-body">
        <span data-testid="local-model-dimensions">{asset.dimensionsSummary}</span>
        <span>{asset.faceCount.toLocaleString()} 三角面（文件读取）</span>
        <p className="text-warning w-full text-caption">边界、连通分量、非流形边、壁厚、修复与质量检查尚未执行。本地模型不会套用示例参数。</p>
      </div>
    </div>
  );

  return (
    <div className="flex-1 min-h-0 overflow-hidden flex flex-col bg-background">
      <div className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
        <header className="h-[52px] shrink-0 bg-surface border-b border-border-subtle px-lg flex items-center justify-between gap-md">
          <div className="flex items-center gap-md min-w-0">
            <h1 className="font-heading text-workspace-title text-text-primary truncate">
              模型分析 · {asset.name} {asset.id}
            </h1>
            <span className="font-caption text-caption text-info whitespace-nowrap shrink-0">
              {asset.sourceType}
            </span>
            <span className="font-technical text-technical text-text-secondary whitespace-nowrap shrink-0">
              输入 {asset.version}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('s08')}
            className="h-[36px] px-md bg-primary hover:bg-primary-hover text-on-primary rounded-sm font-label text-label inline-flex items-center whitespace-nowrap shrink-0 transition-colors duration-state-change"
          >
            基于分析制定方案
          </button>
        </header>

        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Continuous 3D Spatial Analysis Canvas */}
          <main className="flex-1 min-w-0 bg-[#15181A] relative overflow-hidden">
            <SpatialViewport3D
              assetId={asset.id}
              showPatch={false}
              showBoundary={asset.boundaryTag !== 'design_opening'}
              patchOpacity={0}
              patchOnly={false}
              wireframe={false}
              measureMode={false}
              selectedRegion={selectedRegion}
              interactionMode="select"
              resetSignal={resetSignal}
              externalCameraPose={sharedCameraPose}
              viewportId="analysis-main"
              onSelectRegion={setSelectedRegion}
              onCameraPoseChange={(pose) => onSharedCameraChange(pose)}
              onQuaternionChange={setGizmoQuat}
              testId="analysis-3d-viewport"
            />

            <div className="absolute top-lg left-lg z-10 flex items-center gap-md bg-[#1C1F21]/90 border border-border-subtle rounded-sm px-md py-xs pointer-events-none">
              <span className="font-caption text-caption text-error">
                珊瑚细线：检测到边界 {asset.boundaryId}（{asset.edgeCount} 条边）
              </span>
              <span className="text-border-control">|</span>
              <span className="font-caption text-caption text-text-secondary">
                顶圈开口 {asset.openingId}：建议排除
              </span>
            </div>

            <div className="absolute top-lg right-lg z-10 flex items-center gap-sm">
              <span className="px-sm py-xs rounded-sm bg-[#1C1F21]/90 border border-border-subtle font-technical text-caption text-text-muted tabular-nums">
                连通分量: {asset.connectedComponents} · 非流形边: {asset.nonManifoldEdges}
              </span>
              <button
                type="button"
                onClick={() => setResetSignal((n) => n + 1)}
                className="h-[30px] px-sm rounded-sm bg-[#1C1F21]/90 hover:bg-surface-hover border border-border-subtle text-text-secondary font-caption text-caption"
              >
                复位视角
              </button>
            </div>

            <div className="absolute bottom-md left-lg z-10 flex flex-col gap-0.5 pointer-events-none font-technical text-caption text-text-muted tabular-nums">
              <span>
                输入版本: input-{asset.version} ({asset.bbox.x.toFixed(1)} × {asset.bbox.y.toFixed(1)} mm)
              </span>
              <span>面数: {asset.faceCount.toLocaleString()} · 法线方向一致</span>
            </div>

            <div className="absolute bottom-md right-lg z-10">
              <OrientationGizmo
                quaternion={gizmoQuat}
                onSnapPreset={() => setResetSignal((n) => n + 1)}
              />
            </div>
          </main>

          {/* Right Analysis Inspector */}
          <aside className="w-[348px] shrink-0 bg-surface border-l border-border-subtle flex flex-col min-h-0">
            <div className="p-lg border-b border-border-subtle">
              <h2 className="font-heading text-heading text-text-primary">边界与分析摘要</h2>
            </div>

            <div className="flex-1 overflow-y-auto p-lg flex flex-col gap-md">
              <div className="flex flex-col gap-xs">
                <span className="font-label text-label text-text-secondary">
                  示例分析参数（程序化造型，未实算）
                </span>
                <div className="p-md rounded-sm bg-background border border-border-subtle flex flex-col gap-sm">
                  <div className="flex items-center justify-between gap-sm">
                    <span className="font-technical text-technical text-error">
                      {asset.boundaryTitle}
                    </span>
                    <span className="font-caption text-caption text-primary whitespace-nowrap shrink-0">
                      {BOUNDARY_TAG_LABEL[asset.boundaryTag]}
                    </span>
                  </div>
                  <span className="font-caption text-caption text-text-muted">
                    {asset.boundarySubtitle}
                  </span>
                  <div className="flex items-center gap-xs pt-xs">
                    {(
                      [
                        { tag: 'pending_repair', label: '待修复' },
                        { tag: 'design_opening', label: '设计开口' },
                        { tag: 'pending_confirm', label: '待确认' },
                      ] as const
                    ).map((opt) => {
                      const active = asset.boundaryTag === opt.tag;
                      return (
                        <button
                          key={opt.tag}
                          type="button"
                          onClick={() => handleSetBoundaryTag(opt.tag)}
                          className={`px-sm py-xs rounded-xs font-caption text-caption transition-colors duration-state-change ${
                            active
                              ? 'bg-primary-container border border-primary text-primary'
                              : 'bg-surface-raised border border-border-subtle text-text-secondary hover:text-text-primary'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="p-md rounded-sm bg-background border border-border-subtle flex flex-col gap-xs">
                  <div className="flex items-center justify-between gap-sm">
                    <span className="font-technical text-technical text-text-primary">
                      {asset.openingTitle}
                    </span>
                    <span className="font-caption text-caption text-text-secondary whitespace-nowrap shrink-0">
                      设计开口（已排除）
                    </span>
                  </div>
                  <span className="font-caption text-caption text-text-muted">
                    {asset.openingSubtitle}
                  </span>
                </div>
              </div>

              <div className="p-md rounded-sm bg-surface-raised border border-border-subtle flex flex-col gap-xs">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label text-primary">Agent 分析建议（推断）</span>
                  <span className="font-caption text-caption text-text-muted">待人工确认</span>
                </div>
                <p className="font-caption text-caption text-text-secondary leading-relaxed">
                  {asset.agentSuggestion}
                </p>
              </div>

              <button
                type="button"
                disabled
                className="p-sm rounded-sm bg-background hover:bg-surface-hover border border-border-subtle flex items-center justify-between text-left transition-colors duration-state-change"
              >
                <span className="font-caption text-caption text-text-muted">
                  壁厚均匀性高级检查
                </span>
                <span
                  className={`font-caption text-caption ${
                    thicknessChecked ? 'text-success' : 'text-text-muted'
                  }`}
                >
                  未检查 · 服务尚未接入
                </span>
              </button>
            </div>

            <div className="p-lg border-t border-border-subtle bg-surface">
              <button
                type="button"
                onClick={() => onNavigate('s08')}
                className="w-full h-[38px] px-md bg-primary hover:bg-primary-hover text-on-primary rounded-sm font-label text-label inline-flex items-center justify-center transition-colors duration-state-change"
              >
                基于分析制定方案
              </button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};

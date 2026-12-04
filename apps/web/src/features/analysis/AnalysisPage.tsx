import React, { useState } from 'react';
import { OrientationGizmo } from '../../components/OrientationGizmo';
import { SpatialViewport3D } from '../../components/SpatialViewport3D';
import { CameraPose } from '../../three/viewportMath';
import { Asset, BoundaryTag, ScreenId } from '../../types';

interface AnalysisPageProps {
  asset: Asset;
  onNavigate: (screen: ScreenId) => void;
  onUpdateAsset: (assetId: string, patch: Partial<Asset>) => void;
  sharedCameraPose: CameraPose | null;
  onSharedCameraChange: (pose: CameraPose) => void;
}

const BOUNDARY_TAG_LABEL: Record<BoundaryTag, string> = {
  pending_repair: '待修复',
  design_opening: '设计开口',
  pending_confirm: '待确认',
};

export const AnalysisPage: React.FC<AnalysisPageProps> = ({
  asset,
  onNavigate,
  onUpdateAsset,
  sharedCameraPose,
  onSharedCameraChange,
}) => {
  const [selectedRegion, setSelectedRegion] = useState<'R-01' | 'O-01' | 'F-01'>('R-01');
  const [resetSignal, setResetSignal] = useState(0);
  const [gizmoQuat, setGizmoQuat] = useState<[number, number, number, number]>([0, 0, 0, 1]);
  const [thicknessChecked, setThicknessChecked] = useState(false);

  const handleSetBoundaryTag = (tag: BoundaryTag) => {
    onUpdateAsset(asset.id, { boundaryTag: tag });
  };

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

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AppIcon } from '../../components/AppIcon';
import { MagneticItem } from '../../components/MagneticItem';
import { OrientationGizmo } from '../../components/OrientationGizmo';
import { SlidingTabs } from '../../components/SlidingTabs';
import {
  ProjectedAnchor,
  SpatialInteractionMode,
  SpatialViewport3D,
} from '../../components/SpatialViewport3D';
import { StudioAssetArtwork } from '../../components/StudioAssetArtwork';
import { VersionThumbnail } from '../../components/VersionThumbnails';
import { ViewportDock } from '../../components/ViewportDock';
import { PROJECTS_LIST } from '../../demo/fixtures';
import {
  CameraPose,
  RegionKey,
  VersionTrackNodeId,
  WorkbenchStage,
  computeSpatialCalloutLayout,
  resolveWorkbenchVisualState,
} from '../../three/viewportMath';
import { Asset, ReferenceAttachment, RepairRun, ScreenId } from '../../types';
import { canAdopt, canExecute, canReview } from '../../domain/workflow';

export interface StudioSessionState {
  interactionMode: SpatialInteractionMode;
  wireframeEnabled: boolean;
  patchOnly: boolean;
  patchOpacityPct: number;
  measureEnabled: boolean;
  selectedRegion: RegionKey | null;
  stage: WorkbenchStage;
  versionTrack: VersionTrackNodeId;
  agentPanelOpen: boolean;
  planStale: boolean;
}

interface StudioPageProps {
  asset: Asset;
  assets: Asset[];
  run: RepairRun;
  session: StudioSessionState;
  compactHeight: boolean;
  narrowWidth: boolean;
  onUpdateSession: (patch: Partial<StudioSessionState>) => void;
  onSelectAsset: (assetId: string) => void;
  onSelectProject: (projectName: string) => void;
  onNavigate: (screen: ScreenId) => void;
  onUpdateAsset: (assetId: string, patch: Partial<Asset>) => void;
  onStartRun: (asset: Asset, stayInWorkbench?: boolean) => void;
  onCancelRun: () => void;
  onCompleteRunNow: () => void;
  onOpenReport: () => void;
  onOpenArchiveConfirm: () => void;
  onRejectCandidate: (assetId: string, comment: string) => void;
  sharedCameraPose: CameraPose | null;
  onSharedCameraChange: (pose: CameraPose) => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const StudioPage: React.FC<StudioPageProps> = ({
  asset,
  assets,
  run,
  session,
  compactHeight,
  narrowWidth,
  onUpdateSession,
  onSelectAsset,
  onSelectProject,
  onNavigate,
  onUpdateAsset,
  onStartRun,
  onCancelRun,
  onCompleteRunNow,
  onOpenReport,
  onOpenArchiveConfirm,
  onRejectCandidate,
  sharedCameraPose,
  onSharedCameraChange,
}) => {
  const prefersReducedMotion = useReducedMotion();

  // Ephemeral local UI toggles
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [projectedAnchor, setProjectedAnchor] = useState<ProjectedAnchor | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const [gizmoQuat, setGizmoQuat] = useState<[number, number, number, number]>([0, 0, 0, 1]);

  // Progressive disclosure toggles inside floating Agent panel
  const [hoveredRefId, setHoveredRefId] = useState<string | null>(null);
  const [expandedRefId, setExpandedRefId] = useState<string | null>(null);
  const [constraintHelpOpen, setConstraintHelpOpen] = useState(false);
  const [advancedParamsOpen, setAdvancedParamsOpen] = useState(false);
  const [expandedEventStep, setExpandedEventStep] = useState<number | null>(null);
  const [commentExpanded, setCommentExpanded] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [regeneratingPlan, setRegeneratingPlan] = useState(false);

  const {
    interactionMode,
    wireframeEnabled,
    patchOnly,
    patchOpacityPct,
    measureEnabled,
    selectedRegion,
    stage,
    versionTrack,
    agentPanelOpen,
    planStale,
  } = session;

  // Reset ephemeral disclosures when asset changes (never leak another asset's expanded refs)
  useEffect(() => {
    setHoveredRefId(null);
    setExpandedRefId(null);
    setCommentExpanded(false);
  }, [asset.id]);

  const visualState = resolveWorkbenchVisualState(versionTrack, patchOpacityPct, patchOnly);

  const handleSelectVersionTrack = (node: VersionTrackNodeId) => {
    if (node === 'v03' && !canReview(asset)) return;
    onUpdateSession({ versionTrack: node });
    if (node === 'v03' && stage !== 'review') {
      onUpdateSession({ versionTrack: node, stage: 'review' });
    }
  };

  const handleStageSwitch = (next: WorkbenchStage) => {
    if (next === 'plan') {
      onUpdateSession({
        stage: 'plan',
        versionTrack: 'p03',
        selectedRegion: selectedRegion ?? 'R-01',
      });
    } else if (next === 'run') {
      onUpdateSession({ stage: 'run' });
    } else if (next === 'review') {
      if (!canReview(asset)) return;
      onUpdateSession({ stage: 'review', versionTrack: 'v03' });
    }
  };

  const handleRegeneratePlan = () => {
    setRegeneratingPlan(true);
    window.setTimeout(() => {
      setRegeneratingPlan(false);
      onUpdateSession({ planStale: false, versionTrack: 'p03' });
    }, 420);
  };

  const handleExecutePlan = () => {
    if (!canExecute(asset)) return;
    onStartRun(asset, true);
  };

  const handleCompleteAndReview = () => {
    if (run.status === 'completed' && canReview(asset)) {
      onUpdateSession({ stage: 'review', versionTrack: 'v03' }); return;
    }
    onCompleteRunNow();
  };

  const handleSaveVersion = () => {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    onUpdateAsset(asset.id, { savedAt: `${hh}:${mm}` });
    setSaveNotice(`已保存 ${hh}:${mm}`);
    window.setTimeout(() => setSaveNotice(null), 2400);
  };

  const regionTitle =
    selectedRegion === 'R-01'
      ? `${asset.regionId} · 侧壁缺损`
      : selectedRegion === 'O-01'
      ? `${asset.openingId} · 自然开口`
      : selectedRegion === 'F-01'
      ? 'F-01 · 底部基准'
      : '未选中局部区域';

  const regionMeta =
    selectedRegion === 'R-01'
      ? `边界 ${asset.boundaryId} · ${asset.edgeCount} 条开放边`
      : selectedRegion === 'O-01'
      ? '设计开口 · 已排除封闭修复'
      : selectedRegion === 'F-01'
      ? '保护基准面 · 保持原始几何'
      : '点击三维模型缺损处自动展开协作面板';

  const floatingPanelWidth = narrowWidth ? 320 : 348;
  const floatingEdgeGap = compactHeight || narrowWidth ? 12 : 20;

  // Dynamic 3D-anchored spatial callout positioned cleanly left of the floating Agent panel
  const showSpatialCallout =
    Boolean(selectedRegion) &&
    interactionMode !== 'orbit' &&
    Boolean(projectedAnchor?.visible) &&
    (projectedAnchor?.width ?? 0) > (agentPanelOpen ? 860 : 540);

  const calloutLayout =
    showSpatialCallout && projectedAnchor
      ? computeSpatialCalloutLayout(
          projectedAnchor.x,
          projectedAnchor.y,
          projectedAnchor.width,
          projectedAnchor.height,
          agentPanelOpen ? floatingPanelWidth + floatingEdgeGap : 0
        )
      : null;

  const anchorAccentColor =
    selectedRegion === 'R-01'
      ? '#F28F85'
      : selectedRegion === 'O-01'
      ? '#8BC7E8'
      : '#85D4AE';

  const agentStatusLabel =
    stage === 'run'
      ? run.status === 'running'
        ? '本地执行中'
        : run.status === 'completed'
        ? '产物就绪'
        : '已取消'
      : stage === 'review'
      ? asset.isArchived
        ? '已采用归档'
        : asset.status === 'rejected' ? '示例候选已驳回' : '示例候选 · 待评审'
      : planStale
      ? '方案已过时'
      : asset.statusLabel;

  const references: ReferenceAttachment[] = asset.references ?? [];
  const expandedRef = references.find((r) => r.id === expandedRefId) ?? null;

  const versionItems: {
    id: VersionTrackNodeId;
    label: string;
    sublabel: string;
    sublabelClass: string;
    dashed?: boolean;
  }[] = [
    {
      id: 'v01',
      label: 'v01 原始扫描',
      sublabel: '只读基线',
      sublabelClass: 'text-[#929CA5]',
    },
    {
      id: 'v02',
      label: `${asset.version} 输入版本`,
      sublabel: `边界 ${asset.boundaryId}`,
      sublabelClass: 'text-[#F28F85]',
    },
    {
      id: 'p03',
      label: `${asset.planId} 方案预览`,
      sublabel: '执行前示意',
      sublabelClass: 'text-[#EDB263]',
    },
    {
      id: 'v03',
      label: `${asset.candidateVersion} 候选结果`,
      sublabel: asset.isArchived ? '示例已采用' : canReview(asset) ? '示例候选 · 待评审' : '尚未生成',
      sublabelClass: 'text-[#85D4AE]',
      dashed: !canReview(asset),
    },
  ];

  if (asset.localModelId) return (
    <div className="flex-1 min-h-0 relative bg-canvas">
      <SpatialViewport3D assetId={asset.id} showPatch={false} showBoundary={false}
        patchOpacity={0} patchOnly={false} wireframe={wireframeEnabled} measureMode={false}
        selectedRegion={null} interactionMode="orbit" resetSignal={resetSignal}
        viewportId="local-studio" externalCameraPose={sharedCameraPose}
        onCameraPoseChange={(pose) => onSharedCameraChange(pose)} />
      <div className="absolute top-lg left-lg right-lg flex flex-wrap gap-md justify-between">
        <div><h1 className="text-heading">{asset.displayTitle}</h1>
          <p className="text-caption text-text-secondary">{asset.sourceType} · {asset.version} · 真实文件几何</p></div>
        <button onClick={() => onNavigate('s04')} className="px-md py-sm rounded-sm bg-surface">返回资产库</button>
      </div>
      <div className="absolute bottom-lg left-lg right-lg p-md rounded-md bg-surface/95 border border-border-subtle flex flex-wrap gap-md justify-between items-center">
        <div className="text-body"><p>{asset.dimensionsSummary} · {asset.faceCount.toLocaleString()} 三角面</p>
          <p className="text-caption text-warning">修复与检查服务尚未接入，当前仅预览真实模型；本地文件刷新后需重新导入。</p></div>
        <button onClick={() => onUpdateSession({ wireframeEnabled: !wireframeEnabled })} className="px-md h-10 rounded-sm border border-border-control">切换线框</button>
      </div>
    </div>
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#171A1C] text-[#F0EEE9] relative">
      {/* Full-Width Continuous 3D Spatial Viewport (No docked left or right sidebars) */}
      <main className="flex-1 min-h-0 w-full relative bg-[#171A1C] overflow-hidden">
        <SpatialViewport3D
          assetId={asset.id}
          showPatch={visualState.showPatch}
          showBoundary={visualState.showBoundary}
          patchOpacity={visualState.effectivePatchOpacity}
          patchOnly={patchOnly}
          wireframe={wireframeEnabled}
          measureMode={measureEnabled}
          selectedRegion={selectedRegion}
          interactionMode={interactionMode}
          resetSignal={resetSignal}
          externalCameraPose={sharedCameraPose}
          viewportId="studio-main"
          onSelectRegion={(region) => {
            // Selecting a region on the 3D model automatically opens Collaboration State
            onUpdateSession({
              selectedRegion: region,
              agentPanelOpen: true,
              interactionMode: interactionMode === 'orbit' ? 'select' : interactionMode,
            });
          }}
          onCameraPoseChange={(pose) => onSharedCameraChange(pose)}
          onQuaternionChange={setGizmoQuat}
          onAnchorProject={setProjectedAnchor}
          testId="studio-3d-viewport"
        />

        {/* Top-Left Minimal Asset Identity ONLY (Asset Name, Input Version, Source Tag) */}
        <div
          className={`absolute ${
            compactHeight ? 'top-[12px] left-[16px]' : 'top-[20px] left-[24px]'
          } z-20 flex flex-col gap-1 pointer-events-auto max-w-[360px]`}
        >
          <div className="flex items-center gap-sm">
            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              aria-expanded={drawerOpen}
              title="切换当前项目资产"
              className="group inline-flex items-center gap-1.5 text-left rounded-[6px] py-0.5 pr-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80"
            >
              <h1 className="font-heading text-[16px] font-semibold tracking-tight text-[#F0EEE9] group-hover:text-[#EDB263] transition-colors duration-150 truncate">
                {asset.displayTitle}
              </h1>
              <AppIcon
                name={drawerOpen ? 'chevron_left' : 'chevron_down'}
                size={15}
                className="text-[#929CA5] group-hover:text-[#EDB263] transition-colors duration-150"
              />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-caption text-[12px]">
            <span className="font-technical text-[#D8DCE0]">输入 {asset.version}</span>
            <span className="text-[#3C434A]" aria-hidden="true">
              ·
            </span>
            <span
              className={`px-2 py-[1px] rounded-full border text-[11px] ${
                asset.sourceType === '真实扫描'
                  ? 'bg-[#1A2621]/85 border-[#85D4AE]/30 text-[#85D4AE]'
                  : 'bg-[#192128]/85 border-[#8BC7E8]/30 text-[#8BC7E8]'
              }`}
            >
              {asset.sourceType}
            </span>

            {versionTrack === 'p03' && (
              <span className="inline-flex items-center gap-1 px-2 py-[1px] rounded-full bg-[#2E251A]/90 border border-[#EDB263]/35 text-[#EDB263] text-[11px]">
                <span className="w-[5px] h-[5px] rounded-full bg-[#EDB263]" />
                方案预览
              </span>
            )}

            {versionTrack === 'v03' && (
              <span className="inline-flex items-center gap-1 px-2 py-[1px] rounded-full bg-[#1C2A24]/90 border border-[#85D4AE]/35 text-[#85D4AE] text-[11px]">
                候选 {asset.candidateVersion} · 已封闭
              </span>
            )}

            {saveNotice && (
              <span className="text-[#EDB263] font-caption text-[11px]">{saveNotice}</span>
            )}
          </div>
        </div>

        {/* On-Demand Slide-Out Asset Drawer (Default Closed; 288px wide) */}
        <AnimatePresence>
          {drawerOpen && (
            <motion.div
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: prefersReducedMotion ? 0.01 : 0.18, ease: [0.2, 0, 0, 1] }}
              className={`absolute ${
                compactHeight ? 'top-[62px] left-[16px]' : 'top-[74px] left-[24px]'
              } z-30 w-[292px] max-h-[calc(100%-144px)] floating-panel-craft rounded-[10px] flex flex-col overflow-hidden`}
            >
              <div className="px-md py-sm border-b border-[#2B3136] flex items-center justify-between">
                <span className="font-label text-[12.5px] text-[#F0EEE9]">切换工作台资产</span>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="关闭资产抽屉"
                  className="w-[26px] h-[26px] rounded-[6px] hover:bg-[#2C3135] text-[#929CA5] hover:text-[#F0EEE9] inline-flex items-center justify-center"
                >
                  <AppIcon name="close" size={14} />
                </button>
              </div>

              <div className="p-sm border-b border-[#2B3136] flex flex-col gap-1">
                <span className="px-xs font-caption text-[11px] text-[#929CA5]">项目</span>
                {PROJECTS_LIST.map((proj) => (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => {
                      onSelectProject(proj.name);
                      setDrawerOpen(false);
                    }}
                    className={`px-sm py-1.5 rounded-[6px] flex items-center justify-between text-left transition-colors ${
                      proj.name === asset.project
                        ? 'bg-[#24282B] text-[#F0EEE9]'
                        : 'text-[#929CA5] hover:bg-[#24282B]/70 hover:text-[#F0EEE9]'
                    }`}
                  >
                    <span className="font-label text-[12px]">{proj.name}</span>
                    <span className="font-technical text-[11px] text-[#929CA5]">
                      {proj.assetCount} 项
                    </span>
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto p-sm flex flex-col gap-1">
                <span className="px-xs font-caption text-[11px] text-[#929CA5]">项目模型</span>
                {assets.map((item) => {
                  const isCurrent = item.id === asset.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectAsset(item.id);
                        setDrawerOpen(false);
                      }}
                      className={`px-sm py-2 rounded-[6px] flex items-center justify-between gap-sm text-left transition-colors ${
                        isCurrent
                          ? 'bg-[#2C241A] border border-[#EDB263]/45 text-[#F0EEE9]'
                          : 'hover:bg-[#24282B] text-[#BBC0C5] border border-transparent'
                      }`}
                    >
                      <div className="min-w-0 flex flex-col">
                        <span className="font-label text-[12.5px] truncate">{item.displayTitle}</span>
                        <span className="font-caption text-[11px] text-[#929CA5] truncate">
                          输入 {item.version} · {item.sourceType} · {item.statusLabel}
                        </span>
                      </div>
                      {isCurrent && (
                        <span className="font-technical text-[10px] text-[#EDB263] shrink-0">
                          当前
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="p-sm border-t border-[#2B3136] flex items-center gap-xs bg-[#181B1D]">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onNavigate('s05-1');
                  }}
                  className="flex-1 h-[32px] rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] text-[#F0EEE9] font-label text-[12px] inline-flex items-center justify-center gap-xs transition-colors"
                >
                  <AppIcon name="upload_file" size={13} />
                  <span>导入模型</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onNavigate('s04');
                  }}
                  className="flex-1 h-[32px] rounded-[6px] hover:bg-[#24282B] text-[#BBC0C5] hover:text-[#F0EEE9] font-label text-[12px] inline-flex items-center justify-center transition-colors"
                >
                  全部资产库
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Dynamic 3D-Anchored Spatial Callout (Connects cleanly to Floating Agent Panel) */}
        {calloutLayout && selectedRegion && (
          <>
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none z-10"
              aria-hidden="true"
            >
              <circle
                cx={calloutLayout.anchorX}
                cy={calloutLayout.anchorY}
                r={4.5}
                fill="#171A1C"
                stroke={anchorAccentColor}
                strokeWidth={1.5}
              />
              <circle
                cx={calloutLayout.anchorX}
                cy={calloutLayout.anchorY}
                r={1.6}
                fill={anchorAccentColor}
              />
              <polyline
                points={`${calloutLayout.anchorX + 5},${calloutLayout.anchorY - 2} ${
                  calloutLayout.boxLeft - 14
                },${calloutLayout.connectorY} ${calloutLayout.boxLeft},${calloutLayout.connectorY}`}
                fill="none"
                stroke={anchorAccentColor}
                strokeOpacity={0.62}
                strokeWidth={1}
              />
              {agentPanelOpen && (
                <line
                  x1={calloutLayout.boxLeft + 170}
                  y1={calloutLayout.connectorY}
                  x2={calloutLayout.connectorRightX}
                  y2={calloutLayout.connectorY}
                  stroke="#EDB263"
                  strokeOpacity={0.36}
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
              )}
            </svg>

            <div
              style={{
                left: `${calloutLayout.boxLeft}px`,
                top: `${calloutLayout.boxTop}px`,
              }}
              className="absolute z-20 w-[170px] bg-[#1C1F21]/94 border border-[#33393E] rounded-[8px] px-sm py-[6px] shadow-[0_8px_20px_rgba(0,0,0,0.4)] flex flex-col gap-1 pointer-events-auto"
            >
              <div className="flex items-center justify-between gap-xs">
                <span className="font-technical text-[11px] font-medium text-[#F0EEE9] truncate">
                  {selectedRegion} ·{' '}
                  {selectedRegion === 'R-01'
                    ? visualState.isCandidateView
                      ? '新增补片'
                      : '缺损区'
                    : selectedRegion === 'O-01'
                    ? '自然开口'
                    : '保护底座'}
                </span>
                <button
                  type="button"
                  onClick={() => onUpdateSession({ selectedRegion: null })}
                  title="取消选区高亮"
                  aria-label="取消选区高亮"
                  className="text-[#929CA5] hover:text-[#F0EEE9] transition-colors"
                >
                  <AppIcon name="close" size={11} />
                </button>
              </div>
              <div className="flex items-center justify-between gap-xs">
                <span className="font-caption text-[10.5px] text-[#929CA5]">
                  {selectedRegion === 'R-01'
                    ? visualState.isCandidateView
                      ? '边界 90 → 0'
                      : `${asset.edgeCount} 条边界边`
                    : selectedRegion === 'O-01'
                    ? '不封闭'
                    : '只读保护'}
                </span>
                {selectedRegion === 'R-01' && (
                  <button
                    type="button"
                    onClick={() =>
                      visualState.isCandidateView
                        ? onUpdateSession({ versionTrack: 'v02' })
                        : onUpdateSession({
                            versionTrack: versionTrack === 'p03' ? 'v02' : 'p03',
                          })
                    }
                    className="font-label text-[10.5px] text-[#EDB263] hover:text-[#F6C481] whitespace-nowrap transition-colors"
                  >
                    {visualState.isCandidateView
                      ? '对比输入'
                      : versionTrack === 'p03'
                      ? '隐藏预览'
                      : '方案预览'}
                  </button>
                )}
              </div>
            </div>
          </>
        )}

        {/* Top-Right Floating Collapsible Agent Panel (20px inset, 320-360px wide, solid #1C1F21, natural shrink height) */}
        <div
          style={{
            top: `${floatingEdgeGap}px`,
            right: `${floatingEdgeGap}px`,
            bottom: `${compactHeight ? 70 : 88}px`,
          }}
          className="studio-agent-host absolute z-30 flex flex-col items-end pointer-events-none"
        >
          <AnimatePresence mode="wait" initial={false}>
            {!agentPanelOpen ? (
              /* State A: S08 Browse Mode — Compact Floating Entry Pill */
              <motion.div
                key="agent-collapsed"
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.98 }}
                transition={{ duration: prefersReducedMotion ? 0.01 : 0.2, ease: [0.2, 0, 0, 1] }}
                className="pointer-events-auto"
              >
                <button
                  type="button"
                  data-testid="agent-panel-expand-btn"
                  onClick={() =>
                    onUpdateSession({
                      agentPanelOpen: true,
                      interactionMode: 'select',
                      selectedRegion: selectedRegion ?? 'R-01',
                    })
                  }
                  className="floating-panel-craft h-[42px] pl-md pr-sm rounded-full inline-flex items-center gap-sm hover:border-[#4A535C] transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80"
                >
                  <MagneticItem maxOffset={2}>
                    <span className="inline-flex items-center gap-2">
                      <span className="w-[7px] h-[7px] rounded-full bg-[#EDB263] shrink-0" />
                      <span className="font-label text-[13px] text-[#F0EEE9]">修复 Agent</span>
                      <span className="text-[#3C434A]" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-caption text-[12px] text-[#BBC0C5]">
                        {agentStatusLabel}
                      </span>
                      <span className="ml-1 w-[26px] h-[26px] rounded-full bg-[#24282B] border border-[#33393E] flex items-center justify-center text-[#EDB263]">
                        <AppIcon name="panel_open" size={14} />
                      </span>
                    </span>
                  </MagneticItem>
                </button>
              </motion.div>
            ) : (
              /* State B: S08 Collaboration Mode — Floating Collapsible Agent Panel */
              <motion.aside
                key="agent-expanded"
                aria-label="修复 Agent 协作面板"
                data-testid="floating-agent-panel"
                initial={{ opacity: 0, y: -8, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.985 }}
                transition={{ duration: prefersReducedMotion ? 0.01 : 0.2, ease: [0.2, 0, 0, 1] }}
                style={{
                  width: `${floatingPanelWidth}px`,
                }}
                className="studio-agent-aside pointer-events-auto floating-panel-craft rounded-[10px] max-h-full flex flex-col overflow-hidden"
              >
                {/* Sticky Panel Header */}
                <div className="px-lg pt-md pb-sm flex flex-col gap-sm shrink-0 border-b border-[#2B3136]">
                  <div className="flex items-center justify-between gap-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-[7px] h-[7px] rounded-full bg-[#EDB263] shrink-0" />
                      <span className="font-heading text-[14px] font-semibold text-[#F0EEE9]">
                        修复 Agent
                      </span>
                      <span className="px-2 py-[1px] rounded-full bg-[#24282B] border border-[#33393E] font-caption text-[11px] text-[#BBC0C5] truncate">
                        {agentStatusLabel}
                      </span>
                    </div>
                    <button
                      type="button"
                      data-testid="agent-panel-collapse-btn"
                      onClick={() => onUpdateSession({ agentPanelOpen: false })}
                      title="收起 Agent 面板，进入全景浏览态"
                      aria-label="收起 Agent 面板"
                      className="w-[28px] h-[28px] rounded-[6px] hover:bg-[#2C3135] text-[#929CA5] hover:text-[#F0EEE9] inline-flex items-center justify-center transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80"
                    >
                      <AppIcon name="panel_close" size={15} />
                    </button>
                  </div>

                  {/* Magnetic Sliding Tabs (Plan / Execute / Inspect) — switches ONLY panel body */}
                  <SlidingTabs
                    ariaLabel="Agent 协作阶段"
                    size="sm"
                    value={stage}
                    onChange={handleStageSwitch}
                    items={[
                      { id: 'plan', label: '方案' },
                      { id: 'run', label: '执行', disabled: run.assetId !== asset.id || !run.stages.length },
                      { id: 'review', label: '检查', disabled: !canReview(asset) },
                    ]}
                  />
                </div>

                {/* Independently Scrollable Body (Natural Height When Short) */}
                <div
                  className={`flex-1 min-h-0 overflow-y-auto px-lg ${
                    compactHeight ? 'py-sm' : 'py-sm'
                  }`}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {/* ================= TAB 1: PLAN ================= */}
                    {stage === 'plan' && (
                      <motion.div
                        key="tab-plan"
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -3 }}
                        transition={{ duration: prefersReducedMotion ? 0.01 : 0.18 }}
                        className="flex flex-col gap-sm"
                      >
                        {/* 1. Current Selection Context */}
                        <section className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-xs">
                            <span className="font-caption text-[12px] text-[#929CA5]">
                              选区上下文 · {asset.version}
                            </span>
                            <div className="flex items-center gap-1">
                              {(['R-01', 'O-01', 'F-01'] as RegionKey[]).map((rk) => {
                                const active = selectedRegion === rk;
                                return (
                                  <button
                                    key={rk}
                                    type="button"
                                    onClick={() =>
                                      onUpdateSession({
                                        selectedRegion: rk,
                                        interactionMode: 'select',
                                      })
                                    }
                                    className={`px-2 py-[2px] rounded-full font-technical text-[11px] transition-colors ${
                                      active
                                        ? 'bg-[#342B20] text-[#EDB263] border border-[#EDB263]/40'
                                        : 'bg-[#141617] text-[#929CA5] border border-[#2B3136] hover:text-[#F0EEE9]'
                                    }`}
                                  >
                                    {rk}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                          <div className="px-sm py-2 rounded-[8px] bg-[#171A1C] border border-[#2B3136] flex items-center justify-between gap-sm">
                            <div className="min-w-0">
                              <div className="font-label text-[13px] text-[#F0EEE9] truncate">
                                {regionTitle}
                              </div>
                              <div className="font-caption text-[11.5px] text-[#929CA5] truncate">
                                {regionMeta}
                              </div>
                            </div>
                            <span
                              className="w-[8px] h-[8px] rounded-full shrink-0"
                              style={{ backgroundColor: anchorAccentColor }}
                              aria-hidden="true"
                            />
                          </div>
                        </section>

                        {/* 2. Repair Goal */}
                        <section className="flex flex-col gap-1.5">
                          <label
                            htmlFor="repair-goal-input"
                            className="font-caption text-[12px] text-[#929CA5]"
                          >
                            修复目标
                          </label>
                          <textarea
                            id="repair-goal-input"
                            rows={2}
                            value={asset.repairGoal}
                            onChange={(e) => {
                              onUpdateAsset(asset.id, { repairGoal: e.target.value });
                              onUpdateSession({ planStale: true });
                            }}
                            className="w-full px-sm py-2 bg-[#141617] text-[13px] leading-[1.55] text-[#F0EEE9] border border-[#33393E] focus:border-[#EDB263] rounded-[6px] resize-none focus:outline-none transition-colors"
                          />
                        </section>

                        {/* 3. Reference Attachments (Thumbnails + Type Tag, Hover Preview, Click Expand) */}
                        {references.length > 0 && (
                          <section className="flex flex-col gap-1.5 relative">
                            <span className="font-caption text-[12px] text-[#929CA5]">
                              参考资料（{references.length}）
                            </span>
                            <div className="flex flex-wrap gap-xs">
                              {references.map((ref) => {
                                const isExpanded = expandedRefId === ref.id;
                                const isHovered = hoveredRefId === ref.id;
                                return (
                                  <div key={ref.id} className="relative">
                                    <button
                                      type="button"
                                      onMouseEnter={() => setHoveredRefId(ref.id)}
                                      onMouseLeave={() => setHoveredRefId(null)}
                                      onClick={() =>
                                        setExpandedRefId(isExpanded ? null : ref.id)
                                      }
                                      aria-expanded={isExpanded}
                                      className={`h-[36px] pl-1.5 pr-2.5 rounded-[8px] border inline-flex items-center gap-2 text-left transition-colors duration-150 ${
                                        isExpanded
                                          ? 'bg-[#24282B] border-[#EDB263]/55 text-[#F0EEE9]'
                                          : 'bg-[#171A1C] border-[#2E343A] hover:border-[#4A535C] text-[#BBC0C5] hover:text-[#F0EEE9]'
                                      }`}
                                    >
                                      <span className="w-[24px] h-[24px] rounded-[4px] bg-[#141617] border border-[#2B3136] flex items-center justify-center overflow-hidden shrink-0">
                                        {ref.assetPreviewId ? (
                                          <StudioAssetArtwork
                                            assetId={ref.assetPreviewId}
                                            variant="repaired"
                                            className="w-[22px] h-[22px]"
                                          />
                                        ) : (
                                          <AppIcon
                                            name={ref.kind === '尺寸规格' ? 'straighten' : 'image'}
                                            size={13}
                                            className="text-[#8BC7E8]"
                                          />
                                        )}
                                      </span>
                                      <div className="flex flex-col leading-none">
                                        <span className="font-label text-[11.5px] max-w-[116px] truncate">
                                          {ref.title}
                                        </span>
                                        <span className="font-caption text-[10px] text-[#929CA5] mt-[2px]">
                                          {ref.kind}
                                        </span>
                                      </div>
                                    </button>

                                    {/* Lightweight Hover Preview Tooltip */}
                                    {isHovered && !isExpanded && (
                                      <div className="pointer-events-none absolute bottom-[calc(100%+6px)] left-0 z-40 w-[224px] p-sm rounded-[8px] bg-[#24282B] border border-[#3E464E] shadow-[0_10px_26px_rgba(0,0,0,0.5)] flex flex-col gap-1">
                                        {ref.assetPreviewId && (
                                          <div className="h-[78px] rounded-[6px] bg-[#141617] flex items-center justify-center">
                                            <StudioAssetArtwork
                                              assetId={ref.assetPreviewId}
                                              variant="repaired"
                                              className="w-[100px] h-[72px]"
                                            />
                                          </div>
                                        )}
                                        <div className="font-label text-[12px] text-[#F0EEE9]">
                                          {ref.title}
                                        </div>
                                        <div className="font-caption text-[11px] text-[#929CA5]">
                                          {ref.sourceNote} · 点击展开详情
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>

                            {/* Expanded Reference Detail Card */}
                            <AnimatePresence>
                              {expandedRef && (
                                <motion.div
                                  initial={{ opacity: 0, height: 0 }}
                                  animate={{ opacity: 1, height: 'auto' }}
                                  exit={{ opacity: 0, height: 0 }}
                                  transition={{ duration: 0.16 }}
                                  className="overflow-hidden"
                                >
                                  <div className="mt-1 p-sm rounded-[8px] bg-[#171A1C] border border-[#33393E] flex flex-col gap-1.5">
                                    <div className="flex items-center justify-between">
                                      <span className="font-label text-[12px] text-[#F0EEE9]">
                                        {expandedRef.title}
                                      </span>
                                      <span className="font-caption text-[11px] text-[#8BC7E8]">
                                        {expandedRef.kind}
                                      </span>
                                    </div>
                                    <div className="font-technical text-[11px] text-[#929CA5]">
                                      {expandedRef.sourceNote}
                                    </div>
                                    <p className="font-caption text-[12px] text-[#BBC0C5] leading-relaxed">
                                      {expandedRef.summary}
                                    </p>
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </section>
                        )}

                        {/* 4. Constraint Short Tags + Progressive Disclosure */}
                        <section className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between">
                            <span className="font-caption text-[12px] text-[#929CA5]">约束摘要</span>
                            <button
                              type="button"
                              onClick={() => setConstraintHelpOpen((v) => !v)}
                              className="font-caption text-[11px] text-[#929CA5] hover:text-[#F0EEE9] transition-colors"
                            >
                              {constraintHelpOpen ? '收起说明' : '约束说明'}
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              aria-pressed={asset.protectRetained}
                              onClick={() => {
                                onUpdateAsset(asset.id, {
                                  protectRetained: !asset.protectRetained,
                                });
                                onUpdateSession({ planStale: true });
                              }}
                              className={`h-[28px] px-2.5 rounded-full border font-caption text-[12px] inline-flex items-center gap-1 transition-colors ${
                                asset.protectRetained
                                  ? 'bg-[#24282B] border-[#69737C] text-[#F0EEE9]'
                                  : 'bg-[#141617] border-[#2B3136] text-[#929CA5]'
                              }`}
                            >
                              {asset.protectRetained && (
                                <AppIcon name="check" size={12} className="text-[#85D4AE]" />
                              )}
                              <span>保护保留区</span>
                            </button>

                            <button
                              type="button"
                              aria-pressed={asset.preserveOpeningAndBase}
                              onClick={() => {
                                onUpdateAsset(asset.id, {
                                  preserveOpeningAndBase: !asset.preserveOpeningAndBase,
                                });
                                onUpdateSession({ planStale: true });
                              }}
                              className={`h-[28px] px-2.5 rounded-full border font-caption text-[12px] inline-flex items-center gap-1 transition-colors ${
                                asset.preserveOpeningAndBase
                                  ? 'bg-[#24282B] border-[#69737C] text-[#F0EEE9]'
                                  : 'bg-[#141617] border-[#2B3136] text-[#929CA5]'
                              }`}
                            >
                              {asset.preserveOpeningAndBase && (
                                <AppIcon name="check" size={12} className="text-[#85D4AE]" />
                              )}
                              <span>排除开口 {asset.openingId} / 底座</span>
                            </button>
                          </div>

                          {constraintHelpOpen && (
                            <p className="font-caption text-[11.5px] text-[#929CA5] leading-relaxed bg-[#171A1C] border border-[#2B3136] rounded-[6px] px-sm py-1.5">
                              约束标签表达目标要求，是否严格满足由实际方法与独立检查报告核验，不以开关状态代表已保证。
                            </p>
                          )}
                        </section>

                        {/* 5. Agent Method Summary, Evidence & Confirmation (NOT a long form) */}
                        <section className="p-sm rounded-[8px] bg-[#171A1C] border border-[#2E343A] flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-sm">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-label text-[13px] text-[#F0EEE9] truncate">
                                {asset.methodName}
                              </span>
                              <span className="font-technical text-[11px] text-[#EDB263] shrink-0">
                                {asset.planId}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateSession({
                                  versionTrack: versionTrack === 'p03' ? 'v02' : 'p03',
                                })
                              }
                              className={`px-2 py-[2px] rounded-full border font-caption text-[11px] transition-colors shrink-0 ${
                                versionTrack === 'p03'
                                  ? 'bg-[#342B20] border-[#EDB263]/45 text-[#EDB263]'
                                  : 'bg-[#24282B] border-[#33393E] text-[#929CA5] hover:text-[#F0EEE9]'
                              }`}
                            >
                              {versionTrack === 'p03' ? '方案预览：开' : '方案预览：关'}
                            </button>
                          </div>

                          <p className="font-body text-[12.5px] text-[#BBC0C5] leading-[1.55]">
                            {asset.planRationale}
                          </p>

                          {planStale && (
                            <div className="px-sm py-1.5 rounded-[6px] bg-[#302517] border border-[#F3C677]/40 font-caption text-[11.5px] text-[#F3C677]">
                              目标或约束已更新，当前方案已过时，请先重新生成方案。
                            </div>
                          )}

                          {/* Explicit Assumption Confirmation */}
                          <label className="pt-1.5 border-t border-[#262B30] flex items-start gap-2 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={asset.assumptionConfirmed ?? true}
                              onChange={(e) =>
                                onUpdateAsset(asset.id, {
                                  assumptionConfirmed: e.target.checked,
                                })
                              }
                              className="mt-[3px] accent-[#EDB263] cursor-pointer shrink-0"
                            />
                            <span className="font-caption text-[12px] text-[#DFB97C] leading-relaxed">
                              确认假设：{asset.planAssumption}
                            </span>
                          </label>
                        </section>

                        {/* 6. Folded Advanced Parameters & Resource Disclosure */}
                        <section className="border-t border-[#2B3136] pt-xs">
                          <button
                            type="button"
                            onClick={() => setAdvancedParamsOpen((v) => !v)}
                            aria-expanded={advancedParamsOpen}
                            className="w-full py-1 flex items-center justify-between text-left text-[#929CA5] hover:text-[#F0EEE9] transition-colors"
                          >
                            <span className="font-caption text-[12px] inline-flex items-center gap-1.5">
                              <AppIcon name="sliders" size={13} />
                              高级参数、执行位置与数据去向
                            </span>
                            <AppIcon
                              name="chevron_down"
                              size={14}
                              className={`transition-transform duration-150 ${
                                advancedParamsOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {advancedParamsOpen && (
                            <div className="mt-2 p-sm rounded-[8px] bg-[#141617] border border-[#2B3136] flex flex-col gap-1.5 font-caption text-[12px]">
                              <div className="flex justify-between">
                                <span className="text-[#929CA5]">影响范围</span>
                                <span className="text-[#F0EEE9]">
                                  仅 {asset.regionId} · 开口/底座只读
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-[#929CA5]">执行位置</span>
                                <span className="text-[#F0EEE9]">本地 CPU 几何 Worker</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-[#929CA5]">数据去向</span>
                                <span className="text-[#85D4AE]">不上传云端</span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-[#929CA5]">费用估算</span>
                                <span className="text-[#929CA5]">本地计算 · 无云端费用</span>
                              </div>
                              <div className="pt-1.5 mt-1 border-t border-[#262B30] flex items-center gap-md">
                                <button
                                  type="button"
                                  onClick={() => onNavigate('s07')}
                                  className="text-[11.5px] text-[#EDB263] hover:underline"
                                >
                                  模型分析
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onNavigate('s09')}
                                  className="text-[11.5px] text-[#BBC0C5] hover:text-[#F0EEE9]"
                                >
                                  执行详情
                                </button>
                              </div>
                            </div>
                          )}
                        </section>
                      </motion.div>
                    )}

                    {/* ================= TAB 2: EXECUTE (EVENT STREAM) ================= */}
                    {stage === 'run' && (
                      <motion.div
                        key="tab-run"
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -3 }}
                        transition={{ duration: prefersReducedMotion ? 0.01 : 0.18 }}
                        className="flex flex-col gap-md"
                      >
                        <section className="p-sm rounded-[8px] bg-[#171A1C] border border-[#2B3136] flex flex-col gap-1">
                          <div className="flex items-center justify-between">
                            <span className="font-technical text-[12px] text-[#EDB263]">
                              {run.id} · {run.planId}
                            </span>
                            <span className="font-technical text-[12px] text-[#F0EEE9] tabular-nums">
                              已用时 {formatDuration(run.elapsedSeconds)}
                            </span>
                          </div>
                          <div className="font-caption text-[11.5px] text-[#929CA5]">
                            输入 {run.inputVersion} → {run.candidateFile} · {run.executionLocation}
                          </div>
                        </section>

                        <section className="flex flex-col gap-sm">
                          <div className="flex items-center justify-between">
                            <span className="font-caption text-[12px] text-[#929CA5]">
                              结构化工具事件流
                            </span>
                            <button
                              type="button"
                              onClick={() => onNavigate('s09')}
                              className="font-caption text-[11.5px] text-[#EDB263] hover:underline"
                            >
                              完整运行页
                            </button>
                          </div>

                          <div className="flex flex-col gap-xs">
                            {run.stages.map((st) => {
                              const isDone = st.status === 'completed';
                              const isRunning = st.status === 'running';
                              const isOpen = expandedEventStep === st.step;
                              return (
                                <div
                                  key={st.step}
                                  className={`rounded-[8px] border transition-colors ${
                                    isRunning
                                      ? 'bg-[#222528] border-[#EDB263]/45'
                                      : 'bg-[#171A1C] border-[#2B3136]'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedEventStep(isOpen ? null : st.step)
                                    }
                                    className="w-full p-sm flex items-start gap-sm text-left"
                                  >
                                    <span className="mt-0.5 shrink-0">
                                      {isDone ? (
                                        <AppIcon
                                          name="check_circle"
                                          size={14}
                                          className="text-[#85D4AE]"
                                        />
                                      ) : isRunning ? (
                                        <AppIcon
                                          name="autorenew"
                                          size={14}
                                          className="text-[#EDB263]"
                                        />
                                      ) : (
                                        <AppIcon
                                          name="hourglass_empty"
                                          size={14}
                                          className="text-[#69737C]"
                                        />
                                      )}
                                    </span>
                                    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                                      <div className="flex items-center justify-between gap-xs">
                                        <span
                                          className={`font-label text-[12.5px] ${
                                            isRunning
                                              ? 'text-[#EDB263]'
                                              : isDone
                                              ? 'text-[#F0EEE9]'
                                              : 'text-[#929CA5]'
                                          }`}
                                        >
                                          {st.title}
                                        </span>
                                        <span className="font-technical text-[11px] text-[#929CA5] tabular-nums shrink-0">
                                          {st.elapsed}
                                        </span>
                                      </div>
                                      <p className="font-caption text-[11.5px] text-[#BBC0C5] leading-relaxed">
                                        {st.detail}
                                      </p>
                                    </div>
                                  </button>

                                  {isOpen && (
                                    <div className="px-sm pb-sm pt-1 border-t border-[#2B3136] font-technical text-[11px] text-[#929CA5] flex flex-col gap-0.5">
                                      <span>输入快照: input-{run.inputVersion} ({asset.id})</span>
                                      <span>
                                        产物状态:{' '}
                                        {isDone
                                          ? '已写入本地只读缓存'
                                          : isRunning
                                          ? '等待当前工具返回'
                                          : '等待前置阶段'}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </section>

                        <p className="font-caption text-[11.5px] text-[#929CA5] leading-relaxed">
                          仅展示已回传的工具阶段与已用时；无可靠总进度百分比时不虚构倒计时。
                        </p>
                      </motion.div>
                    )}

                    {/* ================= TAB 3: INSPECT / REVIEW ================= */}
                    {stage === 'review' && (
                      <motion.div
                        key="tab-review"
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -3 }}
                        transition={{ duration: prefersReducedMotion ? 0.01 : 0.18 }}
                        className="flex flex-col gap-md"
                      >
                        {/* Camera-locked A/B Comparison Switch */}
                        <section className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between">
                            <span className="font-caption text-[12px] text-[#929CA5]">
                              同相机版本切换
                            </span>
                            <button
                              type="button"
                              onClick={() => onNavigate('s10')}
                              className="font-caption text-[11.5px] text-[#EDB263] hover:underline"
                            >
                              双视口对比
                            </button>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                { id: 'v02', label: `输入 ${asset.version}` },
                                { id: 'p03', label: '半透明叠加' },
                                { id: 'v03', label: `候选 ${asset.candidateVersion}` },
                              ] as { id: VersionTrackNodeId; label: string }[]
                            ).map((item) => {
                              const active = versionTrack === item.id;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => onUpdateSession({ versionTrack: item.id })}
                                  className={`h-[32px] rounded-[6px] border font-label text-[12px] transition-colors ${
                                    active
                                      ? 'bg-[#2C241A] border-[#EDB263]/60 text-[#EDB263]'
                                      : 'bg-[#171A1C] border-[#2B3136] text-[#929CA5] hover:text-[#F0EEE9]'
                                  }`}
                                >
                                  {item.label}
                                </button>
                              );
                            })}
                          </div>
                        </section>

                        {/* Independent Check Evidence */}
                        <section className="p-md rounded-[8px] bg-[#171A1C] border border-[#2B3136] flex flex-col gap-2">
                          <div className="flex items-center justify-between">
                            <span className="font-label text-[12.5px] text-[#F0EEE9]">
                              示例检查说明 · {asset.reportId}
                            </span>
                            <button
                              type="button"
                              onClick={onOpenReport}
                              className="font-caption text-[11.5px] text-[#EDB263] hover:underline"
                            >
                              完整报告
                            </button>
                          </div>
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="text-[#929CA5]">拓扑开放边界</span>
                            <span className="font-technical text-[#85D4AE] tabular-nums">
                              {asset.edgeCount} → 0（示例值）
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="text-[#929CA5]">保留区与开口</span>
                            <span className="text-[#F3C677]">待实算验证</span>
                          </div>
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="text-[#929CA5]">真实形状误差</span>
                            <span className="text-[#F3C677]">
                              {asset.id === 'CONTROL-004'
                                ? 'P95 约 4.45 mm（超限）'
                                : '无完整参照'}
                            </span>
                          </div>
                          <p className="pt-1.5 border-t border-[#262B30] font-caption text-[11.5px] text-[#929CA5] leading-relaxed">
                            造型与参数为演示示意，当前未执行独立几何检查。采用仅记录本次会话的示例决定。
                          </p>
                        </section>

                        {/* Collapsible Review Comment */}
                        <section className="flex flex-col gap-1">
                          <button
                            type="button"
                            onClick={() => setCommentExpanded((v) => !v)}
                            className="w-full py-1 flex items-center justify-between text-left text-[#929CA5] hover:text-[#F0EEE9]"
                          >
                            <span className="font-caption text-[12px]">
                              评审意见（绑定候选 {asset.candidateVersion}）
                            </span>
                            <AppIcon
                              name="chevron_down"
                              size={14}
                              className={`transition-transform duration-150 ${
                                commentExpanded ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                          {commentExpanded && (
                            <textarea
                              rows={2}
                              value={asset.reviewerComment}
                              onChange={(e) =>
                                onUpdateAsset(asset.id, { reviewerComment: e.target.value })
                              }
                              placeholder="记录采用依据或退回修改要求..."
                              className="w-full px-sm py-1.5 bg-[#141617] text-[12px] text-[#F0EEE9] border border-[#33393E] focus:border-[#EDB263] rounded-[6px] resize-none focus:outline-none"
                            />
                          )}
                        </section>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Sticky Footer — Strictly ONE Primary Amber Action per Stage */}
                <div
                  className={`px-lg ${
                    compactHeight ? 'py-sm' : 'py-md'
                  } border-t border-[#2B3136] bg-[#1C1F21] shrink-0`}
                >
                  {stage === 'plan' && (
                    <div className="flex flex-col gap-1.5">
                      {planStale ? (
                        <button
                          type="button"
                          disabled={regeneratingPlan}
                          onClick={handleRegeneratePlan}
                          className="w-full h-[38px] px-md rounded-[6px] btn-primary-craft font-label text-[13px] font-medium inline-flex items-center justify-center gap-xs disabled:opacity-60"
                        >
                          <AppIcon name="auto_fix_high" size={15} />
                          <span>{regeneratingPlan ? '正在重新规划...' : '重新生成方案'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!canExecute(asset)}
                          title={
                            asset.assumptionConfirmed === false
                              ? '请先勾选确认上方方案前提假设'
                              : '基于当前方案提交本地几何修复任务'
                          }
                          onClick={handleExecutePlan}
                          className="w-full h-[38px] px-md rounded-[6px] btn-primary-craft font-label text-[13px] font-medium inline-flex items-center justify-center disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          确认并演示执行
                        </button>
                      )}
                      <div className="flex items-center justify-between pt-0.5">
                        <span className="font-caption text-[11px] text-[#929CA5]">
                          {asset.assumptionConfirmed === false
                            ? '需先确认前提假设'
                            : `绑定输入 ${asset.version} · 方案 ${asset.planId}`}
                        </span>
                        <button
                          type="button"
                          onClick={handleSaveVersion}
                          className="font-caption text-[11.5px] text-[#BBC0C5] hover:text-[#F0EEE9] transition-colors"
                        >
                          另存草稿
                        </button>
                      </div>
                    </div>
                  )}

                  {stage === 'run' && (
                    <div className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        disabled={run.status !== 'running' && !canReview(asset)}
                        onClick={handleCompleteAndReview}
                        className="w-full h-[38px] px-md rounded-[6px] btn-primary-craft font-label text-[13px] font-medium inline-flex items-center justify-center"
                      >
                        {run.status === 'completed' ? '示例候选已就绪' : '模拟完成并载入示例候选'}
                      </button>
                      <div className="flex items-center justify-between pt-0.5">
                        <span className="font-caption text-[11px] text-[#929CA5]">
                          离开页面不取消后台任务
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onCancelRun();
                            onUpdateSession({ stage: 'plan' });
                          }}
                          className="font-caption text-[11.5px] text-[#F28F85] hover:underline"
                        >
                          请求取消
                        </button>
                      </div>
                    </div>
                  )}

                  {stage === 'review' && (
                    <div className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        disabled={!canAdopt(asset)}
                        onClick={onOpenArchiveConfirm}
                        className="w-full h-[38px] px-md rounded-[6px] btn-primary-craft font-label text-[13px] font-medium inline-flex items-center justify-center disabled:opacity-40"
                      >
                        采用候选 {asset.candidateVersion}
                      </button>
                      <div className="flex items-center justify-between pt-0.5">
                        <button
                          type="button"
                          onClick={() => handleStageSwitch('plan')}
                          className="font-caption text-[11.5px] text-[#BBC0C5] hover:text-[#F0EEE9]"
                        >
                          退回调整方案
                        </button>
                        <button
                          type="button"
                          onClick={() => onRejectCandidate(asset.id, asset.reviewerComment)}
                          className="font-caption text-[11.5px] text-[#F28F85] hover:underline"
                        >
                          驳回候选
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </motion.aside>
            )}
          </AnimatePresence>
        </div>

        {/* Viewport Bottom HUD Row: Scale/Legend (Left) + Floating Dock (Center) + XYZ Gizmo (Right) */}
        <div
          className={`absolute inset-x-0 ${
            compactHeight ? 'bottom-[10px] px-[16px]' : 'bottom-[16px] px-[24px]'
          } z-20 flex items-end justify-between gap-sm pointer-events-none`}
        >
          {/* Left Minimal Scale & Semantic Legend */}
          <div className="hidden xl:flex flex-col gap-1 shrink-0 pb-1">
            <div className="flex items-center gap-md font-caption text-[11px] text-[#929CA5]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-[7px] h-[7px] rounded-[2px] bg-[#D8D4CA]" />
                保留区
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#F28F85]">
                <span className="w-[9px] h-[1.5px] bg-[#F28F85]" />
                {asset.boundaryId}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#EDB263]">
                <span className="w-[7px] h-[7px] rounded-[2px] bg-[#EDB263]" />
                新增区域
              </span>
            </div>
            <span className="font-technical text-[11px] text-[#7E8892] tabular-nums whitespace-nowrap">
              Ø {asset.bbox.x.toFixed(0)} × H {asset.bbox.y.toFixed(0)} mm
            </span>
          </div>

          {/* Center Floating Dock (React Bits Dock proximity magnification <= 1.12x, static outer frame) */}
          <div className="mx-auto">
            <ViewportDock
              interactionMode={interactionMode}
              measureEnabled={measureEnabled}
              wireframeEnabled={wireframeEnabled}
              showPatchControls={visualState.showPatch}
              patchOnly={patchOnly}
              patchOpacityPct={Math.round(visualState.effectivePatchOpacity * 100)}
              compact={compactHeight || narrowWidth}
              onSetInteractionMode={(mode) => {
                onUpdateSession({
                  interactionMode: mode,
                  selectedRegion: mode === 'select' ? selectedRegion ?? 'R-01' : selectedRegion,
                });
              }}
              onToggleMeasure={() => onUpdateSession({ measureEnabled: !measureEnabled })}
              onToggleWireframe={() => onUpdateSession({ wireframeEnabled: !wireframeEnabled })}
              onTogglePatchOnly={() => onUpdateSession({ patchOnly: !patchOnly })}
              onChangePatchOpacity={(pct) => onUpdateSession({ patchOpacityPct: pct })}
              onResetCamera={() => setResetSignal((n) => n + 1)}
            />
          </div>

          {/* Right Corner XYZ Orientation Indicator */}
          <div className="pointer-events-auto shrink-0">
            <OrientationGizmo
              quaternion={gizmoQuat}
              compact={compactHeight || narrowWidth}
              onSnapPreset={() => setResetSignal((n) => n + 1)}
            />
          </div>
        </div>
      </main>

      {/* Independent Bottom Version Rail (64px standard / 48px compact) */}
      <footer
        aria-label="模型版本轨道"
        className={`${
          compactHeight ? 'h-[48px] px-[16px]' : 'h-[64px] px-[24px]'
        } shrink-0 bg-[#141617] border-t border-[#262B30] flex items-center justify-between gap-md select-none`}
      >
        <div className="flex items-center gap-xs sm:gap-sm overflow-x-auto min-w-0 py-1">
          <span className="font-caption text-[11.5px] text-[#929CA5] whitespace-nowrap shrink-0 pr-xs hidden sm:inline">
            版本轨道
          </span>

          {versionItems.map((item, idx) => {
            const active = versionTrack === item.id;
            return (
              <React.Fragment key={item.id}>
                {idx > 0 && (
                  <span className="text-[#454D56] text-[11px] shrink-0" aria-hidden="true">
                    →
                  </span>
                )}
                <button
                  type="button"
                  disabled={item.id === 'v03' && !canReview(asset)}
                  title={item.id === 'v03' && !canReview(asset) ? '候选尚未生成' : undefined}
                  onClick={() => handleSelectVersionTrack(item.id)}
                  aria-pressed={active}
                  className={`relative ${
                    compactHeight ? 'h-[36px] px-xs pr-sm' : 'h-[46px] px-xs pr-md'
                  } rounded-[8px] flex items-center gap-sm text-left shrink-0 transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 ${
                    active
                      ? 'bg-[#221E18]'
                      : item.dashed
                      ? 'bg-[#191C1F] border border-dashed border-[#384048] hover:border-[#69737C]'
                      : 'bg-[#191C1F] border border-[#282D32] hover:border-[#3E464E]'
                  }`}
                >
                  {/* Shared Migrating Amber Border Highlight */}
                  {active && (
                    <motion.span
                      layoutId="version-track-active-border"
                      aria-hidden="true"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0.01 }
                          : { type: 'spring', stiffness: 380, damping: 32, mass: 0.8 }
                      }
                      className="absolute inset-0 rounded-[8px] border border-[#EDB263] pointer-events-none"
                    />
                  )}

                  {!compactHeight && (
                    <VersionThumbnail assetId={asset.id} variant={item.id} active={active} />
                  )}

                  <div className="flex flex-col leading-tight">
                    <span
                      className={`font-technical text-[11.5px] whitespace-nowrap ${
                        active ? 'text-[#EDB263]' : 'text-[#F0EEE9]'
                      }`}
                    >
                      {item.label}
                    </span>
                    {!compactHeight && (
                      <span className={`font-caption text-[10.5px] whitespace-nowrap ${item.sublabelClass}`}>
                        {item.sublabel}
                      </span>
                    )}
                  </div>
                </button>
              </React.Fragment>
            );
          })}
        </div>

        <span className="font-caption text-[11px] text-[#7E8892] whitespace-nowrap hidden lg:inline shrink-0">
          切换版本保持当前相机与比例
        </span>
      </footer>

      {/* Slim 24px Status Bar */}
      <div className="h-[24px] shrink-0 bg-[#111314] border-t border-[#212529] px-[16px] sm:px-[24px] flex items-center justify-between gap-md font-caption text-[11px] text-[#7E8892] select-none">
        <div className="flex items-center gap-sm min-w-0 truncate">
          <span className="text-[#929CA5]">{asset.sourceType}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">
            {versionTrack === 'p03'
              ? '当前显示方案预览补片（执行前示意，非实算输出）'
              : versionTrack === 'v03'
              ? '示例候选 · 未运行算法或质量检查；采用仅为会话演示'
              : '程序化演示造型，不代表真实扫描或原始实验网格'}
          </span>
        </div>
        <span className="hidden md:inline font-technical text-[10.5px] text-[#6E7882] shrink-0">
          左键旋转 · 滚轮缩放 · 右键平移 · 点击缺损定位
        </span>
      </div>
    </div>
  );
};

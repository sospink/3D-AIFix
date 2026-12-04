import React, { useEffect, useState } from 'react';
import { AppIcon } from '../components/AppIcon';
import { TopNavBar } from '../components/NavShell';
import { OrientationGizmo } from '../components/OrientationGizmo';
import {
  ProjectedAnchor,
  SpatialInteractionMode,
  SpatialViewport3D,
} from '../components/SpatialViewport3D';
import { VersionThumbnail } from '../components/VersionThumbnails';
import { PROJECTS_LIST } from '../data/mockData';
import {
  CameraPose,
  RegionKey,
  VersionTrackNodeId,
  WorkbenchStage,
  computeSpatialCalloutLayout,
  isCompactViewportHeight,
  resolveWorkbenchVisualState,
} from '../three/viewportMath';
import { Asset, RepairRun, ScreenId } from '../types';

interface S08StudioProps {
  asset: Asset;
  assets: Asset[];
  run: RepairRun;
  onSelectAsset: (assetId: string) => void;
  onNavigate: (screen: ScreenId) => void;
  onUpdateAsset: (assetId: string, patch: Partial<Asset>) => void;
  onStartRun: (asset: Asset, stayInWorkbench?: boolean) => void;
  onCancelRun: () => void;
  onCompleteRunNow: () => void;
  onOpenReport: () => void;
  onOpenArchiveConfirm: () => void;
  onRejectCandidate: (assetId: string, comment: string) => void;
  onOpenCommandPalette: () => void;
  onOpenHelp: () => void;
  sharedCameraPose: CameraPose | null;
  onSharedCameraChange: (pose: CameraPose) => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const S08Studio: React.FC<S08StudioProps> = ({
  asset,
  assets,
  run,
  onSelectAsset,
  onNavigate,
  onUpdateAsset,
  onStartRun,
  onCancelRun,
  onCompleteRunNow,
  onOpenReport,
  onOpenArchiveConfirm,
  onRejectCandidate,
  onOpenCommandPalette,
  onOpenHelp,
  sharedCameraPose,
  onSharedCameraChange,
}) => {
  const [isCompact, setIsCompact] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isCompactViewportHeight(window.innerHeight) : false
  );

  // Top-left Project & Asset Drawer (replaces backend multi-level breadcrumbs)
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Spatial Viewport & Model Interaction State
  const [interactionMode, setInteractionMode] = useState<SpatialInteractionMode>('select');
  const [wireframeEnabled, setWireframeEnabled] = useState(false);
  const [patchOnly, setPatchOnly] = useState(false);
  const [patchOpacityPct, setPatchOpacityPct] = useState(64);
  const [measureEnabled, setMeasureEnabled] = useState(false);
  const [selectedRegion, setSelectedRegion] = useState<RegionKey | null>('R-01');
  const [projectedAnchor, setProjectedAnchor] = useState<ProjectedAnchor | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const [gizmoQuat, setGizmoQuat] = useState<[number, number, number, number]>([0, 0, 0, 1]);

  // Unified Stage-Adaptive Agent Inspector ('plan' | 'run' | 'review') + Creative Version Track
  const [stage, setStage] = useState<WorkbenchStage>('plan');
  const [versionTrack, setVersionTrack] = useState<VersionTrackNodeId>('p03');

  // Progressive Disclosure toggles inside Agent Inspector (keep default uncluttered)
  const [paramsExpanded, setParamsExpanded] = useState(false);
  const [assumptionsExpanded, setAssumptionsExpanded] = useState(true);
  const [commentExpanded, setCommentExpanded] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  useEffect(() => {
    const handleResize = () => {
      setIsCompact(isCompactViewportHeight(window.innerHeight));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const visualState = resolveWorkbenchVisualState(versionTrack, patchOpacityPct, patchOnly);

  const handleSelectVersionTrack = (node: VersionTrackNodeId) => {
    setVersionTrack(node);
    if (node === 'v03') {
      setStage('review');
    } else if (stage === 'review' && (node === 'p03' || node === 'v02')) {
      // Allow camera-locked A/B inspection inside review stage without kicking user out
    }
  };

  const handleStageSwitch = (next: WorkbenchStage) => {
    setStage(next);
    if (next === 'plan') {
      setVersionTrack('p03');
      if (!selectedRegion) setSelectedRegion('R-01');
    } else if (next === 'run') {
      setVersionTrack('p03');
    } else if (next === 'review') {
      setVersionTrack('v03');
    }
  };

  const handleExecutePlan = () => {
    onStartRun(asset, true);
    setStage('run');
    setVersionTrack('p03');
  };

  const handleCompleteAndReview = () => {
    onCompleteRunNow();
    setStage('review');
    setVersionTrack('v03');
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
      ? '已排除封闭修复'
      : selectedRegion === 'F-01'
      ? '保护区域 · 保持原始几何'
      : '点击三维模型缺损处定位上下文';

  // Compute live 3D-anchored spatial callout & hairline connector to right Agent panel
  const showSpatialCallout =
    Boolean(selectedRegion) &&
    interactionMode !== 'orbit' &&
    Boolean(projectedAnchor?.visible) &&
    (projectedAnchor?.width ?? 0) > 480;

  const calloutLayout =
    showSpatialCallout && projectedAnchor
      ? computeSpatialCalloutLayout(
          projectedAnchor.x,
          projectedAnchor.y,
          projectedAnchor.width,
          projectedAnchor.height
        )
      : null;

  const anchorAccentColor =
    selectedRegion === 'R-01'
      ? '#F28F85'
      : selectedRegion === 'O-01'
      ? '#8BC7E8'
      : '#85D4AE';

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-[#131618] text-text-primary">
      {/* Sleek Single-Row Top Navigation Bar */}
      <TopNavBar
        currentScreen="s08"
        onNavigate={onNavigate}
        onOpenCommandPalette={onOpenCommandPalette}
        onOpenHelp={onOpenHelp}
        compact={isCompact}
        userBadge={{ initial: '林', name: '林工', role: '操作员' }}
      />

      {/* Main Split: Expansive Continuous 3D Spatial Stage (~76% width) + 340px Right Agent Inspector */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
      {/* Central Spatial Stage */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden relative">
        {/* Continuous 3D Viewport */}
        <main className="flex-1 min-h-0 relative bg-[#141719] overflow-hidden">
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
              setSelectedRegion(region);
              if (interactionMode === 'orbit') {
                setInteractionMode('select');
              }
            }}
            onCameraPoseChange={(pose) => onSharedCameraChange(pose)}
            onQuaternionChange={setGizmoQuat}
            onAnchorProject={setProjectedAnchor}
            testId="studio-3d-viewport"
          />

          {/* Top-Left Lightweight Asset Identity & Project Drawer Trigger (No heavy chrome) */}
          <div
            className={`absolute ${
              isCompact ? 'top-md left-md' : 'top-lg left-lg'
            } z-20 flex flex-col gap-0.5 pointer-events-auto`}
          >
            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              aria-expanded={drawerOpen}
              className="group inline-flex items-center gap-xs text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded-[4px] py-0.5 pr-sm"
            >
              <span className="font-heading text-[15px] font-semibold tracking-tight text-text-primary group-hover:text-primary transition-colors duration-150">
                {asset.displayTitle}
              </span>
              <AppIcon
                name={drawerOpen ? 'chevron_left' : 'chevron_right'}
                size={15}
                className="text-text-muted group-hover:text-primary transition-colors duration-150"
              />
            </button>
            <div className="flex items-center gap-xs font-caption text-[11px] text-[#8E98A2]">
              <span className="font-technical text-[#C5CCD3]">输入 {asset.version}</span>
              <span aria-hidden="true">·</span>
              <span>{asset.sourceType}</span>
              <span aria-hidden="true">·</span>
              <span>{asset.project}</span>
              {saveNotice && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-primary">{saveNotice}</span>
                </>
              )}
            </div>
          </div>

          {/* Top-Center Contextual Visual Moment Cue: Plan Preview OR Candidate Camera-Locked A/B Toggle */}
          <div
            className={`absolute ${
              isCompact ? 'top-md' : 'top-lg'
            } left-1/2 -translate-x-1/2 z-20 pointer-events-auto`}
          >
            {stage === 'review' ? (
              <div className="inline-flex items-center gap-xs bg-[#181B1E]/90 border border-[#2C3238] rounded-[5px] p-[3px]">
                <button
                  type="button"
                  onClick={() => setVersionTrack('v02')}
                  className={`h-[26px] px-md rounded-[4px] font-label text-[12px] whitespace-nowrap transition-colors duration-150 ${
                    versionTrack === 'v02'
                      ? 'bg-[#282D32] text-text-primary'
                      : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  输入 {asset.version}
                </button>
                <button
                  type="button"
                  onClick={() => setVersionTrack('v03')}
                  className={`h-[26px] px-md rounded-[4px] font-label text-[12px] whitespace-nowrap transition-colors duration-150 ${
                    versionTrack === 'v03'
                      ? 'bg-[#2E261B] text-primary'
                      : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  候选 {asset.candidateVersion}
                </button>
                <button
                  type="button"
                  onClick={() => setVersionTrack('p03')}
                  className={`h-[26px] px-sm rounded-[4px] font-label text-[12px] whitespace-nowrap transition-colors duration-150 ${
                    versionTrack === 'p03'
                      ? 'bg-[#282D32] text-primary'
                      : 'text-text-muted hover:text-text-primary'
                  }`}
                >
                  半透明叠加
                </button>
              </div>
            ) : visualState.viewportModeTag ? (
              <div className="inline-flex items-center gap-sm bg-[#181B1E]/86 border border-[#2C3238] rounded-[5px] px-md h-[28px]">
                <span className="w-[6px] h-[6px] rounded-[1px] bg-primary shrink-0" />
                <span className="font-label text-[12px] text-primary whitespace-nowrap">
                  {visualState.viewportModeTag}
                </span>
                <span className="text-[#3C434A]" aria-hidden="true">
                  |
                </span>
                <span className="font-caption text-[11px] text-text-secondary whitespace-nowrap">
                  {versionTrack === 'p03'
                    ? `半透明琥珀补片 ${patchOpacityPct}%`
                    : versionTrack === 'v01'
                    ? '未标注原始网格'
                    : '边界 90 → 0'}
                </span>
              </div>
            ) : null}
          </div>

          {/* Top-Right Understated Semantic Legend */}
          <div
            className={`absolute ${
              isCompact ? 'top-md right-md' : 'top-lg right-lg'
            } z-20 flex items-center gap-md pointer-events-none`}
          >
            <div className="hidden lg:flex items-center gap-md font-caption text-[11px] text-[#8E98A2]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-[7px] h-[7px] rounded-[1.5px] bg-[#CBC6BC]" />
                保留区
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#E88A80]">
                <span className="w-[9px] h-[1.5px] bg-[#F28F85]" />
                {asset.boundaryId}
              </span>
              <span className="inline-flex items-center gap-1.5 text-primary">
                <span className="w-[7px] h-[7px] rounded-[1.5px] bg-primary" />
                新增补片
              </span>
            </div>
          </div>

          {/* Moment #1: Dynamic 3D-Anchored Spatial Callout + Hairline Connector to Right Agent Inspector */}
          {calloutLayout && selectedRegion && (
            <>
              <svg
                className="absolute inset-0 w-full h-full pointer-events-none z-10"
                aria-hidden="true"
              >
                {/* Tiny spatial ring at exact projected 3D anchor */}
                <circle
                  cx={calloutLayout.anchorX}
                  cy={calloutLayout.anchorY}
                  r={4.5}
                  fill="#141719"
                  stroke={anchorAccentColor}
                  strokeWidth={1.5}
                />
                <circle
                  cx={calloutLayout.anchorX}
                  cy={calloutLayout.anchorY}
                  r={1.6}
                  fill={anchorAccentColor}
                />
                {/* Fine diagonal leader from 3D model point to callout left edge */}
                <polyline
                  points={`${calloutLayout.anchorX + 5},${calloutLayout.anchorY - 2} ${
                    calloutLayout.boxLeft - 14
                  },${calloutLayout.connectorY} ${calloutLayout.boxLeft},${calloutLayout.connectorY}`}
                  fill="none"
                  stroke={anchorAccentColor}
                  strokeOpacity={0.62}
                  strokeWidth={1}
                />
                {/* Delicate horizontal connector hairline linking callout right edge directly to right Agent panel */}
                <line
                  x1={calloutLayout.boxLeft + 170}
                  y1={calloutLayout.connectorY}
                  x2={calloutLayout.connectorRightX}
                  y2={calloutLayout.connectorY}
                  stroke="#EDB263"
                  strokeOpacity={0.34}
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
              </svg>

              <div
                style={{
                  left: `${calloutLayout.boxLeft}px`,
                  top: `${calloutLayout.boxTop}px`,
                }}
                className="absolute z-20 w-[170px] bg-[#181B1E]/92 border border-[#31373E] rounded-[5px] px-sm py-[6px] flex flex-col gap-1 pointer-events-auto"
              >
                <div className="flex items-center justify-between gap-xs">
                  <span className="font-technical text-[11px] font-medium text-text-primary truncate">
                    {selectedRegion} ·{' '}
                    {selectedRegion === 'R-01'
                      ? visualState.isCandidateView
                        ? '新增补片'
                        : '缺损区'
                      : selectedRegion === 'O-01'
                      ? '自然开口'
                      : '底座'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedRegion(null)}
                    title="收起空间标注"
                    aria-label="收起空间标注"
                    className="text-[#7E8791] hover:text-text-primary transition-colors"
                  >
                    <AppIcon name="close" size={11} />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-xs">
                  <span className="font-caption text-[10px] text-[#8E98A2]">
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
                          ? setVersionTrack('v02')
                          : setVersionTrack((prev) => (prev === 'p03' ? 'v02' : 'p03'))
                      }
                      className="font-label text-[10px] text-primary hover:text-primary-hover whitespace-nowrap transition-colors"
                    >
                      {visualState.isCandidateView
                        ? '对比输入'
                        : versionTrack === 'p03'
                        ? '隐藏预览'
                        : '预览补片'}
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {/* Slide-Out Project & Asset Drawer (Opened from Top-Left Asset Trigger) */}
          {drawerOpen && (
            <div className="absolute top-[62px] left-lg z-30 w-[292px] max-h-[calc(100%-130px)] bg-[#171A1D] border border-[#2C3238] rounded-[6px] shadow-2xl flex flex-col overflow-hidden">
              <div className="px-md py-sm border-b border-[#252A2F] flex items-center justify-between">
                <span className="font-label text-[12px] text-text-primary">项目与资产切换</span>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="关闭项目与资产抽屉"
                  className="text-text-muted hover:text-text-primary"
                >
                  <AppIcon name="close" size={14} />
                </button>
              </div>
              <div className="p-sm border-b border-[#252A2F] flex flex-col gap-1">
                <span className="px-xs font-caption text-[11px] text-[#7D8791]">当前项目</span>
                {PROJECTS_LIST.map((proj) => (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => onNavigate('s02')}
                    className={`px-sm py-1.5 rounded-[4px] flex items-center justify-between text-left transition-colors ${
                      proj.name === asset.project
                        ? 'bg-[#202429] text-text-primary'
                        : 'text-text-muted hover:bg-[#1E2226] hover:text-text-primary'
                    }`}
                  >
                    <span className="font-label text-[12px]">{proj.name}</span>
                    <span className="font-technical text-[11px] text-text-muted">
                      {proj.assetCount} 项
                    </span>
                  </button>
                ))}
              </div>
              <div className="flex-1 overflow-y-auto p-sm flex flex-col gap-1">
                <span className="px-xs font-caption text-[11px] text-[#7D8791]">项目内模型资产</span>
                {assets.map((item) => {
                  const isCurrent = item.id === asset.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectAsset(item.id);
                        setSelectedRegion('R-01');
                        setDrawerOpen(false);
                      }}
                      className={`px-sm py-sm rounded-[4px] flex items-center justify-between gap-sm text-left transition-colors ${
                        isCurrent
                          ? 'bg-[#252019] border border-primary/40 text-text-primary'
                          : 'hover:bg-[#1E2226] text-text-secondary border border-transparent'
                      }`}
                    >
                      <div className="min-w-0 flex flex-col">
                        <span className="font-label text-[12px] truncate">{item.displayTitle}</span>
                        <span className="font-caption text-[11px] text-[#848E98] truncate">
                          输入 {item.version} · {item.statusLabel}
                        </span>
                      </div>
                      {isCurrent && (
                        <span className="font-technical text-[10px] text-primary shrink-0">当前</span>
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="p-sm border-t border-[#252A2F] flex items-center justify-between gap-xs bg-[#14171A]">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onNavigate('s05-1');
                  }}
                  className="flex-1 h-[30px] rounded-[4px] bg-[#202429] hover:bg-[#292E34] text-text-primary font-label text-[12px] inline-flex items-center justify-center gap-xs transition-colors"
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
                  className="flex-1 h-[30px] rounded-[4px] hover:bg-[#202429] text-text-secondary hover:text-text-primary font-label text-[12px] inline-flex items-center justify-center transition-colors"
                >
                  全部资产库
                </button>
              </div>
            </div>
          )}

          {/* Bottom Spatial HUD Row: Scale (Left) + Compact Floating Toolbar (Center) + XYZ Gizmo (Right) */}
          <div
            className={`absolute inset-x-0 ${
              isCompact ? 'bottom-sm px-md' : 'bottom-md px-lg'
            } z-20 flex items-end justify-between gap-sm pointer-events-none`}
          >
            {/* Understated Spatial Scale */}
            <div className="hidden md:flex flex-col gap-0.5 shrink-0 pb-0.5">
              <span className="font-technical text-[11px] text-[#8D97A1] tabular-nums whitespace-nowrap">
                Ø {asset.bbox.x.toFixed(0)} × H {asset.bbox.y.toFixed(0)} mm · 10 mm 网格
              </span>
              <span className="font-caption text-[10px] text-[#66707A] whitespace-nowrap">
                左键旋转 · 滚轮缩放 · 右键平移
              </span>
            </div>

            {/* Compact Model-Centric Floating Toolbar (Translucent Dark Graphite) */}
            <div className="pointer-events-auto mx-auto bg-[#181B1E]/88 border border-[#2B3137] rounded-[6px] p-[3px] flex items-center gap-[2px] shrink-0">
              <button
                type="button"
                title="自由旋转观察模型（隐藏选区标注）"
                onClick={() => setInteractionMode('orbit')}
                className={`h-[30px] px-sm rounded-[4px] inline-flex items-center gap-1.5 font-label text-[12px] whitespace-nowrap transition-colors duration-150 ${
                  interactionMode === 'orbit'
                    ? 'bg-[#28241E] text-primary'
                    : 'text-[#A2ABB4] hover:text-text-primary hover:bg-[#22262B]'
                }`}
              >
                <AppIcon name="visibility" size={14} />
                <span>查看</span>
              </button>
              <button
                type="button"
                title="点选三维缺损区域并联动右侧方案"
                onClick={() => {
                  setInteractionMode('select');
                  if (!selectedRegion) setSelectedRegion('R-01');
                }}
                className={`h-[30px] px-sm rounded-[4px] inline-flex items-center gap-1.5 font-label text-[12px] whitespace-nowrap transition-colors duration-150 ${
                  interactionMode === 'select'
                    ? 'bg-[#28241E] text-primary'
                    : 'text-[#A2ABB4] hover:text-text-primary hover:bg-[#22262B]'
                }`}
              >
                <AppIcon name="select_all" size={14} />
                <span>选区</span>
              </button>
              <button
                type="button"
                title="三维尺度标尺"
                onClick={() => setMeasureEnabled((v) => !v)}
                className={`h-[30px] px-sm rounded-[4px] inline-flex items-center gap-1.5 font-label text-[12px] whitespace-nowrap transition-colors duration-150 ${
                  measureEnabled
                    ? 'bg-[#28241E] text-primary'
                    : 'text-[#A2ABB4] hover:text-text-primary hover:bg-[#22262B]'
                }`}
              >
                <AppIcon name="straighten" size={14} />
                <span>测量</span>
              </button>
              <button
                type="button"
                title="切换实体与线框显示"
                onClick={() => setWireframeEnabled((v) => !v)}
                className={`h-[30px] px-sm rounded-[4px] inline-flex items-center gap-1.5 font-label text-[12px] whitespace-nowrap transition-colors duration-150 ${
                  wireframeEnabled
                    ? 'bg-[#28241E] text-primary'
                    : 'text-[#A2ABB4] hover:text-text-primary hover:bg-[#22262B]'
                }`}
              >
                <AppIcon name="grid_on" size={14} />
                <span>线框</span>
              </button>

              {visualState.showPatch && (
                <>
                  <span className="w-[1px] h-[16px] bg-[#2C3238] mx-1" aria-hidden="true" />
                  <button
                    type="button"
                    title="仅高亮新增补片"
                    onClick={() => setPatchOnly((v) => !v)}
                    className={`h-[30px] px-sm rounded-[4px] inline-flex items-center font-label text-[12px] whitespace-nowrap transition-colors duration-150 ${
                      patchOnly
                        ? 'bg-[#28241E] text-primary'
                        : 'text-[#A2ABB4] hover:text-text-primary hover:bg-[#22262B]'
                    }`}
                  >
                    <span>仅看补片</span>
                  </button>
                  <div className="hidden lg:flex items-center gap-1.5 px-1.5">
                    <input
                      type="range"
                      min={20}
                      max={100}
                      value={Math.round(visualState.effectivePatchOpacity * 100)}
                      onChange={(e) => setPatchOpacityPct(Number(e.target.value))}
                      aria-label="补片透明度"
                      title="调整琥珀补片透明度"
                      className="w-[46px] accent-[#EDB263] cursor-pointer"
                    />
                    <span className="font-technical text-[11px] text-primary tabular-nums w-[28px]">
                      {Math.round(visualState.effectivePatchOpacity * 100)}%
                    </span>
                  </div>
                </>
              )}

              <span className="w-[1px] h-[16px] bg-[#2C3238] mx-1" aria-hidden="true" />
              <button
                type="button"
                title="复位至三分之四默认视角"
                onClick={() => setResetSignal((n) => n + 1)}
                className="h-[30px] px-sm rounded-[4px] text-[#A2ABB4] hover:text-text-primary hover:bg-[#22262B] inline-flex items-center gap-1.5 font-label text-[12px] whitespace-nowrap transition-colors duration-150"
              >
                <AppIcon name="center_focus_strong" size={14} />
                <span>复位</span>
              </button>
            </div>

            {/* Dynamic XYZ Orientation Gizmo */}
            <div className="pointer-events-auto shrink-0">
              <OrientationGizmo
                quaternion={gizmoQuat}
                onSnapPreset={() => setResetSignal((n) => n + 1)}
              />
            </div>
          </div>
        </main>

        {/* Bottom Creative-Software Model Version Track (With Model Thumbnails & Lineage) */}
        <footer
          aria-label="模型版本轨道"
          className={`${
            isCompact ? 'h-[60px]' : 'h-[72px]'
          } shrink-0 bg-[#14171A] border-t border-[#23282D] px-lg flex items-center justify-between gap-md select-none`}
        >
          <div className="flex items-center gap-sm overflow-x-auto min-w-0">
            <span className="font-caption text-[11px] text-[#7A848E] whitespace-nowrap shrink-0 pr-xs">
              版本轨道
            </span>

            {/* v01 Raw Scan */}
            <button
              type="button"
              onClick={() => handleSelectVersionTrack('v01')}
              className={`h-[44px] px-xs pr-sm rounded-[5px] flex items-center gap-sm text-left shrink-0 transition-colors duration-150 ${
                versionTrack === 'v01'
                  ? 'bg-[#201C17] border border-primary/60'
                  : 'bg-[#191C20] border border-[#262B30] hover:border-[#394149]'
              }`}
            >
              <VersionThumbnail assetId={asset.id} variant="v01" active={versionTrack === 'v01'} />
              <div className="flex flex-col leading-tight">
                <span
                  className={`font-technical text-[11px] ${
                    versionTrack === 'v01' ? 'text-primary' : 'text-text-primary'
                  }`}
                >
                  v01 原始扫描
                </span>
                <span className="font-caption text-[10px] text-[#7E8892]">只读基线</span>
              </div>
            </button>

            <span className="text-[#454D56] text-[11px] shrink-0" aria-hidden="true">
              →
            </span>

            {/* v02 Input Version */}
            <button
              type="button"
              onClick={() => handleSelectVersionTrack('v02')}
              className={`h-[44px] px-xs pr-sm rounded-[5px] flex items-center gap-sm text-left shrink-0 transition-colors duration-150 ${
                versionTrack === 'v02'
                  ? 'bg-[#201C17] border border-primary/60'
                  : 'bg-[#191C20] border border-[#262B30] hover:border-[#394149]'
              }`}
            >
              <VersionThumbnail assetId={asset.id} variant="v02" active={versionTrack === 'v02'} />
              <div className="flex flex-col leading-tight">
                <span
                  className={`font-technical text-[11px] ${
                    versionTrack === 'v02' ? 'text-primary' : 'text-text-primary'
                  }`}
                >
                  {asset.version} 输入版本
                </span>
                <span className="font-caption text-[10px] text-[#E4887F]">
                  边界 {asset.boundaryId}
                </span>
              </div>
            </button>

            <span className="text-[#454D56] text-[11px] shrink-0" aria-hidden="true">
              →
            </span>

            {/* p03 Plan Preview */}
            <button
              type="button"
              onClick={() => {
                setVersionTrack('p03');
                if (stage === 'review') setStage('plan');
              }}
              className={`h-[44px] px-xs pr-sm rounded-[5px] flex items-center gap-sm text-left shrink-0 transition-colors duration-150 ${
                versionTrack === 'p03'
                  ? 'bg-[#201C17] border border-primary/60'
                  : 'bg-[#191C20] border border-[#262B30] hover:border-[#394149]'
              }`}
            >
              <VersionThumbnail assetId={asset.id} variant="p03" active={versionTrack === 'p03'} />
              <div className="flex flex-col leading-tight">
                <span
                  className={`font-technical text-[11px] ${
                    versionTrack === 'p03' ? 'text-primary' : 'text-text-primary'
                  }`}
                >
                  {asset.planId} 方案预览
                </span>
                <span className="font-caption text-[10px] text-primary/80">半透明补片</span>
              </div>
            </button>

            <span className="text-[#454D56] text-[11px] shrink-0" aria-hidden="true">
              →
            </span>

            {/* v03 Candidate Result */}
            <button
              type="button"
              onClick={() => handleSelectVersionTrack('v03')}
              className={`h-[44px] px-xs pr-sm rounded-[5px] flex items-center gap-sm text-left shrink-0 transition-colors duration-150 ${
                versionTrack === 'v03'
                  ? 'bg-[#201C17] border border-primary/60'
                  : 'bg-[#191C20] border border-dashed border-[#384048] hover:border-primary/50'
              }`}
            >
              <VersionThumbnail assetId={asset.id} variant="v03" active={versionTrack === 'v03'} />
              <div className="flex flex-col leading-tight">
                <span
                  className={`font-technical text-[11px] ${
                    versionTrack === 'v03' ? 'text-primary' : 'text-text-primary'
                  }`}
                >
                  {asset.candidateVersion} 候选结果
                </span>
                <span className="font-caption text-[10px] text-[#85D4AE]">
                  {asset.isArchived ? '已采用归档' : '已封闭 · 待评审'}
                </span>
              </div>
            </button>
          </div>

          <span className="font-caption text-[11px] text-[#6E7882] whitespace-nowrap hidden xl:inline shrink-0">
            同相机同比例切换
          </span>
        </footer>
      </div>

      {/* Independent 340px Stage-Adaptive Right Agent Inspector (Stable Dark Charcoal, Refined Hairline Hierarchy) */}
      <aside className="w-[340px] shrink-0 bg-[#171A1D] border-l border-[#252A2F] flex flex-col min-h-0">
        {/* Top Stage Switcher — Single Area Adapts Across Plan -> Execute -> Review */}
        <div className="px-lg pt-sm border-b border-[#252A2F] flex items-center justify-between shrink-0">
          <div role="tablist" aria-label="Agent 协作阶段" className="flex items-center gap-lg">
            {(
              [
                { id: 'plan', label: '方案' },
                { id: 'run', label: '执行' },
                { id: 'review', label: '评审' },
              ] as { id: WorkbenchStage; label: string }[]
            ).map((tab) => {
              const active = stage === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleStageSwitch(tab.id)}
                  className={`h-[38px] border-b-2 font-label text-[13px] transition-colors duration-150 ${
                    active
                      ? 'border-primary text-text-primary'
                      : 'border-transparent text-[#7D8791] hover:text-text-secondary'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
          <span className="font-caption text-[11px] text-[#9EA8B2] whitespace-nowrap">
            {stage === 'run'
              ? run.status === 'running'
                ? '本地执行中'
                : run.status === 'completed'
                ? '产物已就绪'
                : '已取消'
              : stage === 'review'
              ? asset.isArchived
                ? '已采用归档'
                : '检查通过 · 待评审'
              : asset.statusLabel}
          </span>
        </div>

        {/* Stage Content Body — Editorial Hairline Sections, Progressive Disclosure, Zero Nested Card Clutter */}
        <div
          className={`flex-1 overflow-y-auto px-lg ${
            isCompact ? 'py-sm' : 'py-md'
          } flex flex-col`}
        >
          {/* ================= STAGE 1: PLAN & SELECTION CONTEXT ================= */}
          {stage === 'plan' && (
            <>
              {/* 1. Current Selection (Directly linked to 3D canvas via hairline) */}
              <section className={`${isCompact ? 'pb-sm' : 'pb-md'} border-b border-[#24292E]`}>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-caption text-[11px] text-[#7D8791]">当前选区</span>
                  <div className="flex items-center gap-xs">
                    {(['R-01', 'O-01', 'F-01'] as RegionKey[]).map((rk) => (
                      <button
                        key={rk}
                        type="button"
                        onClick={() => {
                          setSelectedRegion(rk);
                          setInteractionMode('select');
                        }}
                        className={`px-1.5 py-0.5 rounded-[3px] font-technical text-[10px] transition-colors ${
                          selectedRegion === rk
                            ? 'bg-[#28241E] text-primary'
                            : 'text-[#7C8690] hover:text-text-primary'
                        }`}
                      >
                        {rk}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="font-heading text-[14px] font-medium text-text-primary">
                  {regionTitle}
                </div>
                <div className="font-caption text-[12px] text-[#8E98A2] mt-0.5">{regionMeta}</div>
              </section>

              {/* 2. Repair Goal (Clean inline editable prose) */}
              <section
                className={`${isCompact ? 'py-sm' : 'py-md'} border-b border-[#24292E] flex flex-col gap-1.5`}
              >
                <label
                  htmlFor="repair-goal-input"
                  className="font-caption text-[11px] text-[#7D8791]"
                >
                  修复目标
                </label>
                <textarea
                  id="repair-goal-input"
                  rows={2}
                  value={asset.repairGoal}
                  onChange={(e) => onUpdateAsset(asset.id, { repairGoal: e.target.value })}
                  className="w-full px-sm py-1.5 bg-[#131618] text-[13px] leading-relaxed text-text-primary border border-[#272C31] focus:border-primary/70 rounded-[4px] resize-none focus:outline-none transition-colors"
                />
              </section>

              {/* 3. Key Constraints (Concise 2-item checklist) */}
              <section
                className={`${isCompact ? 'py-sm' : 'py-md'} border-b border-[#24292E] flex flex-col gap-2`}
              >
                <span className="font-caption text-[11px] text-[#7D8791]">关键约束</span>
                <label className="flex items-center gap-sm text-[12.5px] text-text-primary cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={asset.protectRetained}
                    onChange={(e) =>
                      onUpdateAsset(asset.id, { protectRetained: e.target.checked })
                    }
                    className="accent-[#EDB263] rounded-[3px] cursor-pointer"
                  />
                  <span>保护保留区域几何不变</span>
                </label>
                <label className="flex items-center gap-sm text-[12.5px] text-text-primary cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={asset.preserveOpeningAndBase}
                    onChange={(e) =>
                      onUpdateAsset(asset.id, { preserveOpeningAndBase: e.target.checked })
                    }
                    className="accent-[#EDB263] rounded-[3px] cursor-pointer"
                  />
                  <span>排除自然开口 {asset.openingId} 与底座 F-01</span>
                </label>
              </section>

              {/* 4. Agent Strategy Summary, Scope & Assumptions */}
              <section
                className={`${isCompact ? 'py-sm' : 'py-md'} border-b border-[#24292E] flex flex-col gap-2`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-label text-[12px] text-primary">
                    Agent 方案 · {asset.planId}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setVersionTrack((prev) => (prev === 'p03' ? 'v02' : 'p03'))
                    }
                    className={`font-caption text-[11px] transition-colors ${
                      versionTrack === 'p03'
                        ? 'text-primary hover:text-primary-hover'
                        : 'text-[#8E98A2] hover:text-text-primary'
                    }`}
                  >
                    {versionTrack === 'p03' ? '方案预览：开' : '开启方案预览'}
                  </button>
                </div>

                <div className="font-label text-[13px] text-text-primary">
                  {asset.methodName}
                </div>
                <p className="font-body text-[12.5px] text-[#C2C8CE] leading-relaxed">
                  {asset.planRationale}
                </p>

                <div className="flex items-center justify-between text-[11.5px] pt-1">
                  <span className="text-[#7D8791]">修改范围</span>
                  <span className="text-text-secondary">
                    仅 {asset.regionId} · 开口与底座只读
                  </span>
                </div>

                {/* Collapsible Assumption notice (open by default on 1440x900, toggleable) */}
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setAssumptionsExpanded((v) => !v)}
                    className="w-full flex items-center justify-between text-left py-0.5"
                  >
                    <span className="font-caption text-[11px] text-[#E6B86E]">待确认假设</span>
                    <AppIcon
                      name={assumptionsExpanded ? 'chevron_left' : 'chevron_right'}
                      size={12}
                      className="text-[#7D8791] -rotate-90"
                    />
                  </button>
                  {assumptionsExpanded && (
                    <p className="mt-1 font-caption text-[12px] text-[#DFB97C] leading-relaxed">
                      {asset.planAssumption}
                    </p>
                  )}
                </div>
              </section>

              {/* 5. Progressive Disclosure: References, Parameters & Execution Details */}
              <section className="pt-sm">
                <button
                  type="button"
                  onClick={() => setParamsExpanded((v) => !v)}
                  aria-expanded={paramsExpanded}
                  className="w-full flex items-center justify-between py-1 text-left text-[#8E98A2] hover:text-text-primary transition-colors"
                >
                  <span className="font-label text-[12px]">参考资料与执行参数</span>
                  <AppIcon
                    name={paramsExpanded ? 'chevron_left' : 'chevron_right'}
                    size={14}
                    className={paramsExpanded ? '-rotate-90 transition-transform' : 'transition-transform'}
                  />
                </button>
                {paramsExpanded && (
                  <div className="mt-2 pb-sm flex flex-col gap-1.5 text-[12px]">
                    <div className="flex justify-between">
                      <span className="text-[#7D8791]">尺寸先验</span>
                      <span className="font-technical text-text-secondary tabular-nums">
                        Ø{asset.bbox.x} × {asset.bbox.y} mm
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#7D8791]">执行位置</span>
                      <span className="text-text-secondary">本地 CPU 几何</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#7D8791]">数据去向</span>
                      <span className="text-success">不上传云端</span>
                    </div>
                    <div className="pt-1.5 flex items-center gap-md">
                      <button
                        type="button"
                        onClick={() => onNavigate('s07')}
                        className="font-caption text-[11px] text-primary hover:underline"
                      >
                        打开模型分析 (S07)
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('s09')}
                        className="font-caption text-[11px] text-[#8E98A2] hover:text-text-primary"
                      >
                        执行日志 (S09)
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </>
          )}

          {/* ================= STAGE 2: AGENT EXECUTION & TOOL EVENTS ================= */}
          {stage === 'run' && (
            <>
              <section className="pb-md border-b border-[#24292E] flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-technical text-[12px] text-primary">
                    {run.id} · {run.planId}
                  </span>
                  <span className="font-technical text-[12px] text-text-primary tabular-nums">
                    已用时 {formatDuration(run.elapsedSeconds)}
                  </span>
                </div>
                <div className="font-caption text-[12px] text-[#8E98A2]">
                  输入 {run.inputVersion} → 产物 {run.candidateFile} · {run.executionLocation}
                </div>
              </section>

              <section className="py-md border-b border-[#24292E] flex flex-col gap-md">
                <span className="font-caption text-[11px] text-[#7D8791]">工具执行事件</span>
                <div className="flex flex-col gap-sm">
                  {run.stages.map((st) => {
                    const isDone = st.status === 'completed';
                    const isRunning = st.status === 'running';
                    return (
                      <div key={st.step} className="flex items-start gap-sm">
                        <div className="mt-0.5 shrink-0">
                          {isDone ? (
                            <AppIcon name="check_circle" size={14} className="text-success" />
                          ) : isRunning ? (
                            <AppIcon name="autorenew" size={14} className="text-primary" />
                          ) : (
                            <AppIcon name="hourglass_empty" size={14} className="text-[#5F6872]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                          <div className="flex items-center justify-between gap-xs">
                            <span
                              className={`font-label text-[12.5px] ${
                                isRunning
                                  ? 'text-primary'
                                  : isDone
                                  ? 'text-text-primary'
                                  : 'text-[#7D8791]'
                              }`}
                            >
                              {st.title}
                            </span>
                            <span className="font-technical text-[11px] text-[#8E98A2] tabular-nums shrink-0">
                              {st.elapsed}
                            </span>
                          </div>
                          <p className="font-caption text-[11.5px] text-[#8A949E] leading-relaxed">
                            {st.detail}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="pt-md flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-caption text-[11px] text-[#7D8791]">阶段产物</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('s09')}
                    className="font-caption text-[11px] text-primary hover:underline"
                  >
                    完整执行页 (S09)
                  </button>
                </div>
                <div className="flex items-center justify-between py-xs">
                  <span className="font-technical text-[12px] text-text-primary">
                    {run.candidateFile}
                  </span>
                  <span className="font-caption text-[11px] text-[#8E98A2]">
                    {run.status === 'completed' ? '已生成 · 可评审' : '待导出'}
                  </span>
                </div>
              </section>
            </>
          )}

          {/* ================= STAGE 3: CANDIDATE REVIEW & ADOPTION ================= */}
          {stage === 'review' && (
            <>
              {/* Camera-locked Input vs Candidate switcher summary */}
              <section className="pb-md border-b border-[#24292E] flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-caption text-[11px] text-[#7D8791]">候选与输入对比</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('s10')}
                    className="font-caption text-[11px] text-primary hover:underline"
                  >
                    并排双视口 (S10)
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-xs">
                  <button
                    type="button"
                    onClick={() => setVersionTrack('v02')}
                    className={`py-2 px-sm rounded-[4px] border text-left transition-colors ${
                      versionTrack === 'v02'
                        ? 'bg-[#22262B] border-[#505A64] text-text-primary'
                        : 'bg-[#131618] border-[#252A2F] text-[#8E98A2] hover:text-text-primary'
                    }`}
                  >
                    <div className="font-technical text-[11px]">输入 {asset.version}</div>
                    <div className="font-caption text-[10px] opacity-80">原始缺损基线</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setVersionTrack('v03')}
                    className={`py-2 px-sm rounded-[4px] border text-left transition-colors ${
                      versionTrack === 'v03'
                        ? 'bg-[#252019] border-primary/60 text-primary'
                        : 'bg-[#131618] border-[#252A2F] text-[#8E98A2] hover:text-text-primary'
                    }`}
                  >
                    <div className="font-technical text-[11px]">候选 {asset.candidateVersion}</div>
                    <div className="font-caption text-[10px] opacity-80">{asset.methodName}</div>
                  </button>
                </div>
              </section>

              {/* Independent Geometry Check Summary (Honest & Credible) */}
              <section className="py-md border-b border-[#24292E] flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-caption text-[11px] text-[#7D8791]">
                    独立检查 · 报告 {asset.reportId}
                  </span>
                  <button
                    type="button"
                    onClick={onOpenReport}
                    className="font-caption text-[11px] text-primary hover:underline"
                  >
                    完整报告
                  </button>
                </div>
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[#8E98A2]">拓扑开放边界</span>
                  <span className="font-technical text-success tabular-nums">
                    {asset.edgeCount} → 0（已封闭）
                  </span>
                </div>
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[#8E98A2]">保留区与开口</span>
                  <span className="text-success">未改动</span>
                </div>
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[#8E98A2]">真实形状误差</span>
                  <span className="text-[#DFB97C]">无完整参照</span>
                </div>
                <p className="font-caption text-[11.5px] text-[#8E98A2] leading-relaxed pt-0.5">
                  几何检查已通过，曲面合理性仍需人员切换视角复核后决定采用。
                </p>
              </section>

              {/* Plan Premise & Progressive Review Comment */}
              <section className="pt-md flex flex-col gap-2">
                <div className="flex flex-col gap-1">
                  <span className="font-caption text-[11px] text-[#7D8791]">
                    方案前提（{asset.planId}）
                  </span>
                  <p className="font-caption text-[12px] text-[#B6BDC4] leading-relaxed">
                    {asset.planAssumption}
                  </p>
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setCommentExpanded((v) => !v)}
                    className="w-full flex items-center justify-between py-1 text-left text-[#8E98A2] hover:text-text-primary"
                  >
                    <span className="font-caption text-[11px]">评审意见（绑定 {asset.candidateVersion}）</span>
                    <AppIcon
                      name={commentExpanded ? 'chevron_left' : 'chevron_right'}
                      size={13}
                      className={commentExpanded ? '-rotate-90 transition-transform' : 'transition-transform'}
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
                      className="mt-1 w-full px-sm py-1.5 bg-[#131618] text-[12px] text-text-primary border border-[#272C31] focus:border-primary/70 rounded-[4px] resize-none focus:outline-none"
                    />
                  )}
                </div>
              </section>
            </>
          )}
        </div>

        {/* Sticky Stage-Specific Primary Action Footer — Always Visible on 1440×900 & 1512×740 */}
        <div
          className={`${
            isCompact ? 'px-lg py-sm' : 'px-lg py-md'
          } border-t border-[#252A2F] bg-[#171A1D] shrink-0`}
        >
          {stage === 'plan' && (
            <div className="flex items-center gap-sm">
              <button
                type="button"
                onClick={handleExecutePlan}
                className="flex-1 h-[36px] px-md bg-primary hover:bg-primary-hover text-on-primary rounded-[5px] font-label text-[13px] font-medium inline-flex items-center justify-center transition-colors duration-150"
              >
                确认并执行
              </button>
              <button
                type="button"
                onClick={handleSaveVersion}
                className="h-[36px] px-md bg-[#202428] hover:bg-[#292E34] text-text-secondary hover:text-text-primary border border-[#2D3339] rounded-[5px] font-label text-[12.5px] inline-flex items-center justify-center transition-colors duration-150 whitespace-nowrap"
              >
                另存版本
              </button>
            </div>
          )}

          {stage === 'run' && (
            <div className="flex items-center gap-sm">
              <button
                type="button"
                onClick={handleCompleteAndReview}
                className="flex-1 h-[36px] px-md bg-primary hover:bg-primary-hover text-on-primary rounded-[5px] font-label text-[13px] font-medium inline-flex items-center justify-center transition-colors duration-150"
              >
                {run.status === 'completed' ? '进入候选评审' : '完成并评审候选'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onCancelRun();
                  setStage('plan');
                }}
                className="h-[36px] px-md bg-[#202428] hover:bg-[#292E34] text-text-secondary hover:text-text-primary border border-[#2D3339] rounded-[5px] font-label text-[12.5px] inline-flex items-center justify-center transition-colors duration-150 whitespace-nowrap"
              >
                取消
              </button>
            </div>
          )}

          {stage === 'review' && (
            <div className="flex flex-col gap-xs">
              <button
                type="button"
                onClick={onOpenArchiveConfirm}
                className="w-full h-[36px] px-md bg-primary hover:bg-primary-hover text-on-primary rounded-[5px] font-label text-[13px] font-medium inline-flex items-center justify-center transition-colors duration-150"
              >
                采用候选 {asset.candidateVersion}
              </button>
              <div className="grid grid-cols-2 gap-xs">
                <button
                  type="button"
                  onClick={() => handleStageSwitch('plan')}
                  className="h-[30px] rounded-[4px] bg-[#1F2327] hover:bg-[#282D33] text-text-secondary hover:text-text-primary font-label text-[12px] transition-colors"
                >
                  退回调整
                </button>
                <button
                  type="button"
                  onClick={() => onRejectCandidate(asset.id, asset.reviewerComment)}
                  className="h-[30px] rounded-[4px] bg-[#1F2327] hover:bg-[#2A2020] text-[#E4887F] font-label text-[12px] transition-colors"
                >
                  驳回候选
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>
      </div>
    </div>
  );
};

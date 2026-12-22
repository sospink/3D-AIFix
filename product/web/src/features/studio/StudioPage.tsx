import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AppIcon } from '../../components/AppIcon';
import { StudioAgentPanel } from '../../components/StudioAgentPanel';
import { usePlatformStatus } from '../platform/PlatformStatusProvider';
import { PresetAssemblyPanel, type AssemblyBinding } from './PresetAssemblyPanel';
import { MagneticItem } from '../../components/MagneticItem';
import { OrientationGizmo } from '../../components/OrientationGizmo';
import { SlidingTabs } from '../../components/SlidingTabs';
import { StudioSelect } from '../../components/StudioSelect';
import { supportsTopologyCleanup } from '../analysis/analysisDiagnostics';
import { InputQualityPanel } from '../analysis/InputQualityPanel';
import { TaskFailureNotice } from '../production/TaskFailureNotice';
import {
  CameraSnapPreset,
  ProjectedAnchor,
  SpatialInteractionMode,
  SpatialViewport3D,
} from '../../components/SpatialViewport3D';
import { CopyIdButton } from '../../components/CopyIdButton';
import { StudioAssetArtwork } from '../../components/StudioAssetArtwork';
import { VersionThumbnail } from '../../components/VersionThumbnails';
import { ViewportDock } from '../../components/ViewportDock';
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
import type { Job, MeshAnalysis, PlanDraft, QualityReport } from '../production/types';
import { radialBoundaryPair } from '../../domain/repairTargets';
import type { FreeformDraft } from '../../domain/freeformParameters';
import { requiresConfirmedSymmetryPlane } from '../../domain/symmetryStrategies';
import { RepairContextPanel, type RepairContextBinding } from './RepairContextPanel';
import { StudioTemplateControls, type StudioTemplateBinding } from '../templates/StudioTemplateControls';
import { PlanDraftSummary } from './PlanDraftSummary';
import { describeTaskFailure } from '../../domain/taskFailures';

export interface StudioViewportContext {
  renderLayer?: React.ComponentProps<typeof SpatialViewport3D>['renderLayer'];
  resetSignal: number;
  cameraPreset?: { preset: CameraSnapPreset; seq: number };
  onSelectRegion: () => void;
  onQuaternion: (value: [number, number, number, number]) => void;
  onAnchorProject: (anchor: ProjectedAnchor) => void;
}
import { GuidedRepairAction, GuidedRepairPanel } from './GuidedRepairPanel';
import { IndependentGeometryEvidence } from './IndependentGeometryEvidence';
import { RepairParameterEvidence } from './RepairParameterEvidence';
import type { TrackItem } from './versionTrack';
import { RepairPlayback } from './RepairPlayback';
import type { RepairPlayerBinding } from './useRepairPlayback';
import { progressCaption } from './repairPlaybackData';
import { PlayCircle } from 'lucide-react';

export interface StudioBackendBinding {
  playback?: RepairPlayerBinding;
  onReplay?: () => void;
  onWatch?: () => void;
  versionPager?: React.ReactNode;
  assetPager?: React.ReactNode;
  taskHistory?: { items: Job[]; total?: number; controls: React.ReactNode };
  currentExecution?: Job;
  measuredPlane?: boolean;
  parameterOptions?: import('./parameterEvidence').RepairOption[];
  executionParameters?: import('../production/types').RepairPlan | null;
  guided?: import('./useGuidedRepair').GuidedRepair;
  referenceView?: { showingOriginal: boolean; show: (fit: boolean) => void };
  reviewSourceId?: string;
  viewportLabel?: string;
  trackSelection?: string;
  assembly?: AssemblyBinding;
  assemblyChecking?: boolean;
  assemblyLookupError?: string;
  retryAssemblyLookup?: () => void;
  renderViewport: (context: StudioViewportContext) => React.ReactNode;
  statusLabel: string;
  currentVersionKind: string;
  selectedVersionId: string;
  versions: TrackItem[];
  onSelectVersion: (id: string) => void;
  analysis: MeshAnalysis | null;
  boundaryId: string;
  onBoundaryChange: (id: string) => void;
  goal: string;
  onGoalChange: (goal: string) => void;
  draft: PlanDraft | null;
  planStatus: string;
  planError: string;
  actionError: string;
  planning: boolean;
  submitting?: 'plan' | 'repair' | null;
  repairState?: string;
  busy: boolean;
  canOperate: boolean;
  hasActiveTask: boolean;
  analysisRunning: boolean;
  analysisFailure?: { code: string; taskId: string };
  hasCandidate: boolean;
  batchSaved?: boolean;
  hasPatch: boolean;
  confirmed: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
  symmetryConfirmed: boolean;
  donor?: { picking: boolean; point: [number, number, number] | null; radius: string; issue?: string;
    pick: () => void; clear: () => void; changeRadius: (value: string) => void };
  onSymmetryConfirmedChange: (confirmed: boolean) => void;
  planeNormal: string;
  onPlaneNormalChange: (normal: string) => void;
  planeOffset: string;
  onPlaneOffsetChange: (offset: string) => void;
  onAnalyze: () => void;
  onGenerate: () => void;
  onExecute: () => void;
  freeformValues?: FreeformDraft;
  onFreeformChange?: (values: FreeformDraft) => void;
  onFeedback?: (taskId: string) => void;
  canFeedback?: boolean;
  feedbackTaskId?: string;
  feedbackSummary?: { parentTaskId: string; round: number };
  onSaveGoal: () => void;
  onOpenCompare: () => void;
  onMakeExhibit?: () => void;
  hasExhibitDraft?: boolean;
  onOpenFiles: () => void;
  onOpenAnalysis: () => void;
  onOpenConsole?: () => void;
  tasks: Job[];
  selectedCandidateTaskId?: string;
  onCancelTask: (id: string) => void;
  quality: QualityReport | null;
  inputVersionId: string;
  candidateVersionId?: string;
  decisionState?: 'ADOPT' | 'REJECT';
  readOnlyReason?: string;
  onFocusCurrent: () => void;
  projectAssetCount: number;
  repairContext?: RepairContextBinding;
  focusedContextTitle?: string;
  focusedContextMeta?: string;
  planningBlockedReason?: string;
  executionBlockedReason?: string;
  templates?: StudioTemplateBinding;
  projectReadOnlyReason?: string;
}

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
  backend?: StudioBackendBinding;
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
  backend,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const { preset } = usePlatformStatus();

  // Ephemeral local UI toggles
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [advancedWorkflow, setAdvancedWorkflow] = useState(false);
  const [projectedAnchor, setProjectedAnchor] = useState<ProjectedAnchor | null>(null);
  const [resetSignal, setResetSignal] = useState(0);
  const [cameraPreset, setCameraPreset] = useState<{ preset: CameraSnapPreset; seq: number }>({ preset: 'iso', seq: 0 });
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
    if (backend) { onUpdateSession({ stage: next }); return; }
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

  const regionTitle = backend
    ? backend.focusedContextTitle ?? (backend.boundaryId ? `${backend.boundaryId} · 待修复边界` : '尚未选择待修复边界')
    : selectedRegion === 'R-01'
      ? `${asset.regionId} · 侧壁缺损`
      : selectedRegion === 'O-01'
      ? `${asset.openingId} · 自然开口`
      : selectedRegion === 'F-01'
      ? 'F-01 · 底部基准'
      : '未选中局部区域';

  const regionMeta = backend
    ? backend.focusedContextMeta ?? (backend.analysis?.boundaryLoops.find(loop => loop.id === backend.boundaryId)
      ? `${backend.analysis.boundaryLoops.find(loop => loop.id === backend.boundaryId)!.edgeCount} 条开放边 · 实算边界`
      : '请从实际检测到的边界中选择，保留功能开口')
    : selectedRegion === 'R-01'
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

  const awaitingAssembly = preset && stage === 'plan' && backend?.canOperate && !backend.readOnlyReason &&
    (backend.assemblyChecking || !!backend.assembly || !!backend.assemblyLookupError);
  const agentStatusLabel = backend ? backend.statusLabel :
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

  const versionItems: TrackItem[] = backend?.versions ?? [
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
  const trackRef = React.useRef<HTMLDivElement>(null);
  const activeTrackId = backend ? backend.trackSelection ?? backend.selectedVersionId : versionTrack;
  useEffect(() => {
    const rail = trackRef.current;
    const active = rail?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
    if (!rail || !active || rail.scrollWidth <= rail.clientWidth) return;
    const bounds = rail.getBoundingClientRect(), card = active.getBoundingClientRect();
    if (card.left < bounds.left || card.right > bounds.right) {
      rail.scrollBy({ left: card.left - bounds.left + (card.width - bounds.width) / 2,
        behavior: prefersReducedMotion ? 'instant' : 'smooth' });
    }
  }, [activeTrackId, versionItems.length, prefersReducedMotion]);

  if (asset.localModelId && !backend) return (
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
    <div className="app-page-background flex-1 min-h-0 flex flex-col overflow-hidden text-[#F0EEE9] relative">
      {/* Full-Width Continuous 3D Spatial Viewport (No docked left or right sidebars) */}
      <main className="app-page-background flex-1 min-h-0 w-full relative overflow-hidden">
        {backend ? backend.renderViewport({
          renderLayer: backend.playback ? renderer => <RepairPlayback key={backend.playback!.request.taskId}
            renderer={renderer} binding={backend.playback!} /> : undefined,
          resetSignal,
          cameraPreset,
          onSelectRegion: () => onUpdateSession({ selectedRegion: backend.boundaryId ? 'R-01' : null, agentPanelOpen: true, interactionMode: 'select' }),
          onQuaternion: setGizmoQuat,
          onAnchorProject: setProjectedAnchor,
        }) : <SpatialViewport3D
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
          cameraPreset={cameraPreset}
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
        />}

        {backend?.playback && <button type="button" className="repair-view-fallback live-btn secondary"
          onClick={backend.playback.close}>返回工作台</button>}
        {!backend?.playback && <>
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
              className="group inline-flex items-center gap-1.5 text-left rounded-[6px] py-0.5 pr-1.5"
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
            {backend && <button type="button" onClick={backend.onOpenFiles} title="资产资料与文件"
              aria-label="查看资产资料与文件" className="w-[28px] h-[28px] rounded-[6px] inline-flex items-center justify-center text-[#929CA5] hover:text-[#EDB263]">
              <AppIcon name="file_text" size={15} />
            </button>}
          </div>

          <div className="flex flex-wrap items-center gap-2 font-caption text-[12px]">
            <span className="font-technical text-[#D8DCE0]">{backend?.viewportLabel ?? `输入 ${asset.version}`}</span>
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

            {!backend && versionTrack === 'p03' && (
              <span className="inline-flex items-center gap-1 px-2 py-[1px] rounded-full bg-[#2E251A]/90 border border-[#EDB263]/35 text-[#EDB263] text-[11px]">
                <span className="w-[5px] h-[5px] rounded-full bg-[#EDB263]" />
                方案预览
              </span>
            )}

            {versionTrack === 'v03' && (
              <span className="inline-flex items-center gap-1 px-2 py-[1px] rounded-full bg-[#1C2A24]/90 border border-[#85D4AE]/35 text-[#85D4AE] text-[11px]">
                候选 {asset.candidateVersion} · {backend ? '真实计算产物' : '已封闭'}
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
                {[{ id: asset.project, name: asset.project, assetCount: backend?.projectAssetCount }].map((proj) => (
                  <button
                    key={proj.id}
                    type="button"
                    disabled={!!backend}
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

              {backend?.assetPager}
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
        <AnimatePresence>
        {calloutLayout && selectedRegion && (
          <motion.div
            key={`callout-${selectedRegion}`}
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.16, ease: [0.23, 1, 0.32, 1] }}
            className="pointer-events-none absolute inset-0 z-20"
          >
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
                  stroke="var(--kin-yellow, #e2e626)"
                  strokeOpacity={0.32}
                  strokeWidth={1}
                  strokeDasharray="3 3"
                />
              )}
            </svg>

            <motion.div
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.96, y: 3 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: prefersReducedMotion ? 0.01 : 0.16, ease: [0.23, 1, 0.32, 1] }}
              style={{
                left: `${calloutLayout.boxLeft}px`,
                top: `${calloutLayout.boxTop}px`,
              }}
              className="absolute z-20 w-[170px] bg-[#1C1F21]/94 backdrop-blur-md border border-[#33393E] rounded-[10px] px-sm py-[6px] shadow-[0_8px_20px_rgba(0,0,0,0.4)] flex flex-col gap-1 pointer-events-auto"
            >
              <div className="flex items-center justify-between gap-xs">
                <span className="font-technical text-[11px] font-medium text-[#F0EEE9] truncate">
                  {backend ? regionTitle : <>{selectedRegion} · {selectedRegion === 'R-01'
                    ? visualState.isCandidateView
                      ? '新增补片'
                      : '缺损区'
                    : selectedRegion === 'O-01'
                    ? '自然开口'
                    : '保护底座'}</>}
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
                  {backend ? regionMeta : selectedRegion === 'R-01'
                    ? visualState.isCandidateView
                      ? '边界 90 → 0'
                      : `${asset.edgeCount} 条边界边`
                    : selectedRegion === 'O-01'
                    ? '不封闭'
                    : '只读保护'}
                </span>
                {selectedRegion === 'R-01' && !backend && (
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
            </motion.div>
          </motion.div>
        )}
        </AnimatePresence>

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
                  className="floating-panel-craft h-[42px] pl-md pr-sm rounded-full inline-flex items-center gap-sm hover:border-[#4A535C] transition-[border-color,transform] duration-150 active:scale-[0.97]"
                >
                  <MagneticItem maxOffset={2}>
                    <span className="inline-flex items-center gap-2">
                      <span className="w-[7px] h-[7px] rounded-full bg-[#EDB263] shrink-0" />
                      <span className="font-label text-[13px] text-[#F0EEE9]">{preset ? '修复 Agent · 预置演示' : '修复 Agent'}</span>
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
              <StudioAgentPanel
                key="agent-expanded"
                label="修复 Agent 协作面板"
                testId="floating-agent-panel"
                title={preset ? '修复 Agent · 预置演示' : '修复 Agent'}
                status={agentStatusLabel}
                style={{ width: `${floatingPanelWidth}px` }}
                closeTestId="agent-panel-collapse-btn"
                closeTitle="收起 Agent 面板，进入全景浏览态"
                closeLabel="收起 Agent 面板"
                onClose={() => onUpdateSession({ agentPanelOpen: false })}
                tabs={<SlidingTabs
                    ariaLabel="Agent 协作阶段"
                    size="sm"
                    value={stage}
                    onChange={handleStageSwitch}
                    items={[
                      { id: 'plan', label: '方案' },
                      { id: 'run', label: '执行', disabled: backend ? !backend.tasks.length : run.assetId !== asset.id || !run.stages.length },
                      { id: 'review', label: '检查', disabled: backend ? !backend.hasCandidate : !canReview(asset) },
                    ]}
                />}
              >

                {/* Independently Scrollable Body (Natural Height When Short) */}
                <div
                  className={`flex-1 min-h-0 overflow-y-auto px-lg ${
                    compactHeight ? 'py-sm' : 'py-sm'
                  }`}
                >
                  {backend ? <AnimatePresence mode="wait" initial={false}><motion.div key={`actual-${stage}`} initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -3 }}
                      transition={{ duration: prefersReducedMotion ? .01 : .18 }}
                      className="flex flex-col gap-sm backend-studio-content">
                      {stage === 'plan' && backend.referenceView && <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between text-caption">
                          <span>{backend.referenceView.showingOriginal ? '修复前 · 缺臂原件' : '试拼参考 · 尚未补缝'}</span>
                          <button type="button" className="live-text-button" onClick={() => backend.referenceView?.show(backend.referenceView.showingOriginal)}>
                            {backend.referenceView.showingOriginal ? '预览前臂试拼' : '返回缺臂原件'}
                          </button>
                        </div>
                        <p className="text-text-muted text-caption">前臂与握拳来自同一尊陶俑的实扫参考。下方孔位和补缝数据以试拼网格为准。</p>
                      </div>}
                      {preset && stage === 'plan' && !awaitingAssembly && !backend.referenceView && <p className="text-caption text-text-secondary">
                        按实测网格和选区匹配预置方案，不调用外部 AI。确认后由本地计算节点修复。
                      </p>}
                      {preset && stage === 'plan' && !backend.readOnlyReason && backend.canOperate && (
                        backend.assembly ? <PresetAssemblyPanel binding={backend.assembly} /> :
                          backend.assemblyChecking ? <p role="status" className="text-caption text-text-secondary">正在核对扫描分件…</p> :
                          backend.assemblyLookupError && <p role="alert" className="text-caption text-warning">
                            配准信息读取失败。{backend.assemblyLookupError}
                            <button type="button" className="live-text-button" onClick={backend.retryAssemblyLookup}>重试</button>
                          </p>
                      )}
                      {awaitingAssembly ? null : backend.guided && stage === 'plan' && !advancedWorkflow && !backend.readOnlyReason ?
                        <GuidedRepairPanel flow={backend.guided} focus={backend.boundaryId} onFocus={backend.onBoundaryChange}
                          analysisReady={!!backend.analysis} analysisRunning={backend.analysisRunning} analysisFailed={!!backend.analysisFailure}
                          referenceFit={!!backend.referenceView}
                          onAnalyze={backend.onAnalyze} onAdvanced={() => { backend.referenceView?.show(true); setAdvancedWorkflow(true); }} /> :
                        <>{advancedWorkflow && stage === 'plan' && <button type="button" className="self-start text-caption text-primary" onClick={() => setAdvancedWorkflow(false)}>← 返回快捷修复</button>}
                        <ActualStudioContent binding={backend} stage={stage} planStale={planStale} /></>}
                    </motion.div></AnimatePresence> : <AnimatePresence mode="wait" initial={false}>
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
                            className="studio-prompt-input"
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
                  </AnimatePresence>}
                </div>

                {/* Sticky Footer — Strictly ONE Primary Amber Action per Stage */}
                <div
                  className={`px-lg ${
                    compactHeight ? 'py-sm' : 'py-md'
                  } border-t border-[#2B3136] bg-[#1C1F21] shrink-0`}
                >
                  {backend ? (awaitingAssembly || (backend.guided && stage === 'plan' && !advancedWorkflow && !backend.readOnlyReason)
                    ? !awaitingAssembly && backend.guided?.suggestion && backend.guided.canWrite && !backend.guided.plan?.repairTaskId && !backend.guided.stale
                      ? <GuidedRepairAction flow={backend.guided} />
                      : <span className="text-caption text-text-muted">输入版本 {backend.inputVersionId.slice(0,8)}</span>
                    : <ActualStudioActions binding={backend} stage={stage} planStale={planStale} />) : <>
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
                  </>}
                </div>
              </StudioAgentPanel>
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
          <div className="kin-geometry-key hidden xl:flex flex-col gap-1 shrink-0 pb-1">
            {backend?.referenceView?.showingOriginal || (backend?.reviewSourceId && backend.reviewSourceId === backend.selectedVersionId) ?
              <span className="text-caption text-text-secondary">原始扫描 · 尚未接入前臂</span> : <>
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
              {backend ? backend.analysis ? `输入尺寸 ${asset.dimensionsSummary}` : '尺寸待服务端分析' : `Ø ${asset.bbox.x.toFixed(0)} × H ${asset.bbox.y.toFixed(0)} mm`}
            </span>
            </>}
          </div>

          {/* Center Floating Dock (React Bits Dock proximity magnification <= 1.12x, static outer frame) */}
          <div className="mx-auto">
            <ViewportDock
              interactionMode={interactionMode}
              measureEnabled={measureEnabled}
              wireframeEnabled={wireframeEnabled}
              showPatchControls={backend ? backend.hasPatch : visualState.showPatch}
              patchOnly={patchOnly}
              patchOpacityPct={backend ? patchOpacityPct : Math.round(visualState.effectivePatchOpacity * 100)}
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
              selectionDisabledReason={backend ? !backend.analysis?.boundaryLoops.length ? '当前版本尚无可选择的实际边界' : !backend.boundaryId ? '请先在面板选定实际边界，再点选对应三维标注' : (backend.analysis.boundaryLoops.find(loop => loop.id === backend.boundaryId)?.edgeCount ?? 0) > 10000 ? '该边界超过当前三维标注上限，请使用面板列表选择' : undefined : undefined}
              measurementDisabledReason={backend && (!backend.analysis || backend.currentVersionKind !== 'CANONICAL') ? '包围盒测量仅在已分析的输入工作版本提供；不支持任意两点测距' : undefined}
              measurementTitle={backend ? '显示实算输入包围盒与参考网格；不支持任意两点测距' : undefined}
            />
          </div>

          {/* Right Corner XYZ Orientation Indicator */}
          <div className="pointer-events-auto shrink-0">
            <OrientationGizmo
              quaternion={gizmoQuat}
              compact={compactHeight || narrowWidth}
              onSnapPreset={(preset) => setCameraPreset((prev) => ({ preset, seq: prev.seq + 1 }))}
            />
          </div>
        </div>
        </>}
      </main>

      {/* Independent Bottom Version Rail (64px standard / 48px compact) */}
      <footer
        aria-label="模型版本轨道"
        className={`${
          compactHeight ? 'h-[48px] px-[16px]' : 'h-[64px] px-[24px]'
        } shrink-0 bg-[#141617] border-t border-[#262B30] flex items-center justify-between gap-md select-none`}
      >
        <div ref={trackRef} className="flex items-center gap-xs sm:gap-sm overflow-x-auto min-w-0 py-1">
          <span className="font-caption text-[11.5px] text-[#929CA5] whitespace-nowrap shrink-0 pr-xs hidden sm:inline">
            修复过程
          </span>

          {versionItems.map((item, idx) => {
            const active = activeTrackId === item.id;
            return (
              <React.Fragment key={item.id}>
                {idx > 0 && (
                  <span className="text-[#454D56] text-[11px] shrink-0" aria-hidden="true">
                    →
                  </span>
                )}
                <button
                  type="button"
                  disabled={backend ? !!item.disabledReason : item.id === 'v03' && !canReview(asset)}
                  title={backend ? item.disabledReason ?? item.title : item.id === 'v03' && !canReview(asset) ? '候选尚未生成' : undefined}
                  onClick={() => backend ? backend.onSelectVersion(item.id) : handleSelectVersionTrack(item.id as VersionTrackNodeId)}
                  aria-pressed={active}
                  className={`relative ${
                    compactHeight ? 'h-[36px] px-xs pr-sm' : 'h-[46px] px-xs pr-md'
                  } rounded-[8px] flex items-center gap-sm text-left shrink-0 transition-[background-color,border-color,transform] duration-150 active:not-disabled:scale-[0.97] ${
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

                  {backend && !item.previewUrl ? <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center w-[44px] h-[32px] rounded-sm ${active ? 'text-primary bg-primary-container' : 'text-text-secondary bg-background'}`}>
                    {item.dashed ? <AppIcon name="file_text" size={15} /> : <span className="text-[11px] tabular-nums">{String(idx + 1).padStart(2, '0')}</span>}
                  </span> : (!compactHeight || backend) && (
                    <VersionThumbnail assetId={asset.id} variant={backend ? backend.currentVersionKind === 'CANDIDATE' ? 'v03' : 'v02' : item.id as VersionTrackNodeId}
                      realFile={!!backend} previewUrl={item.previewUrl} formatLabel={item.formatLabel} active={active} />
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

        {backend?.versionPager}
        <span className="font-caption text-[11px] text-[#7E8892] whitespace-nowrap hidden xl:inline shrink-0">
          切换版本保持当前相机与比例
        </span>
      </footer>

      {/* Slim 24px Status Bar */}
      <div className="h-[24px] shrink-0 bg-[#111314] border-t border-[#212529] px-[16px] sm:px-[24px] flex items-center justify-between gap-md font-caption text-[11px] text-[#7E8892] select-none">
        <div className="flex items-center gap-sm min-w-0 truncate">
          <span className="text-[#929CA5]">{asset.sourceType}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate">
            {backend ? '真实上传与计算文件 · 候选测量结果见「检查」' : versionTrack === 'p03'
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

const actualWarningLabels: Record<string, string> = {
  NON_MANIFOLD_MESH_REQUIRES_MANUAL_REVIEW: '检测到非流形结构，需要人工复核。',
  DEGENERATE_FACES_REQUIRE_MANUAL_REVIEW: '检测到退化面，请先核对输入几何。',
  INCONSISTENT_WINDING_REQUIRES_MANUAL_REVIEW: '部分三角面绕序不一致，需要人工复核。',
  BOUNDARY_VISUALIZATION_LIMIT: '边界数量超过可视化上限，请先简化或人工确定范围。',
  BRANCHED_OR_OPEN_BOUNDARY_REQUIRES_MANUAL_REVIEW: '边界分叉或无法形成闭环，需要人工确定修复范围。',
  OPEN_BOUNDARY_IS_NOT_AUTOMATICALLY_A_DEFECT_CONFIRM_FUNCTIONAL_OPENINGS: '开放边界不一定是缺损，请保留杯口、设计孔等功能开口。',
  EXPLICIT_BOUNDARY_SELECTION_REQUIRED: '存在多条边界，必须明确选择本次待修复边界。',
  GEOMETRY_ONLY_PREVIEW_MATERIALS_NOT_PRESERVED: '当前工作版本仅包含几何，未保留原始材质与贴图。',
};
const actualMethodNames: Record<string, string> = {
  multi_boundary_patch_v1: '多边界补片与退化面清理', topology_cleanup_v1: '退化面清理',
  planar_patch_v1: '平面局部补洞', cylindrical_patch_v1: '圆柱曲面补全',
  mirror_patch_v1: '对称结构补全', radial_shell_patch_v1: '环向内外壳补全', freeform_patch_v1: '局部自由曲面补全', local_symmetry_patch_v1: '局部对应部件补建 · 研究', manual_review: '人工复核',
};
const actualTaskNames: Record<string, string> = {
  ANALYZE_MODEL: '读取与网格分析', AGENT_PLAN: '受控方案规划', REPAIR_MODEL: '几何修复与独立检查', REFERENCE_VISION: '参考图AI理解',
};
const actualStateNames: Record<string, string> = {
  QUEUED: '排队中', RUNNING: '执行中', COMPLETED: '已完成', FAILED: '失败',
  CANCEL_REQUESTED: '取消中', CANCELLED: '已取消',
};

function ActualStudioContent({ binding: b, stage, planStale }: { binding: StudioBackendBinding; stage: WorkbenchStage; planStale: boolean }) {
  const [advanced, setAdvanced] = useState(false);
  const { preset } = usePlatformStatus();
  const block = 'p-sm rounded-[8px] bg-[#171A1C] border border-[#2B3136]';
  const muted = 'font-caption text-[12px] text-[#929CA5]';
  const field = 'w-full px-sm py-2 bg-[#141617] text-[13px] leading-[1.55] text-[#F0EEE9] border border-[#33393E] focus:border-[#EDB263] rounded-[6px] focus:outline-none';
  const recoverFailure = (code?: string | null) => {
    const recovery = describeTaskFailure(code).recovery;
    if (recovery === 'PLAN') b.onFocusCurrent();
    else if (recovery === 'ANALYSIS') b.onOpenAnalysis();
    else b.onOpenFiles();
  };
  const notices = <>{b.actionError && <p role="alert" className="p-sm rounded-[6px] border border-[#704844] bg-[#2B2020] text-[#F28F85] text-[12px] leading-relaxed">{b.actionError}</p>}{b.planError && <p role="alert" className="p-sm rounded-[6px] border border-[#704844] text-[#F28F85] text-[12px] leading-relaxed">{b.planError}</p>}{b.analysisFailure&&<div className="flex flex-col gap-2"><TaskFailureNotice code={b.analysisFailure.code} title="模型分析未完成" /><button type="button" onClick={b.onOpenFiles} className="self-start text-[12px] text-primary hover:underline">{b.canOperate?'查看模型与文件 · 更换输入版本':'查看模型与文件'}</button></div>}{stage !== 'plan' && b.templates?.snapshot && <p className="text-[11px] text-text-muted">当时方案模板：{b.templates.snapshot.name} · r{b.templates.snapshot.revision}（不可变快照）</p>}</>;
  if (stage === 'run') {
    const ordered = [...b.tasks].sort((a, c) => (c.createdAt ?? c.created_at ?? '').localeCompare(a.createdAt ?? a.created_at ?? ''));
    const current = b.currentExecution ?? ordered.find(job => job.id === b.selectedCandidateTaskId) ??
      ordered.find(job => job.inputVersionId === b.inputVersionId && (job.type ?? job.taskType ?? job.task_type) === 'REPAIR_MODEL') ??
      ordered.find(job => job.inputVersionId === b.inputVersionId);
    const history = b.taskHistory?.items ?? ordered.filter(job => job.id !== current?.id);
    function record(task: Job, selected: boolean) {
      const type = task.type ?? task.taskType ?? task.task_type ?? '';
      const active = ['QUEUED', 'RUNNING', 'CANCEL_REQUESTED'].includes(task.status);
      return <details key={task.id} open={selected || undefined} className={`${block} group`}>
        <summary className="cursor-pointer list-none flex items-start gap-2"><AppIcon name={task.status === 'COMPLETED' ? 'check_circle' : task.status === 'FAILED' ? 'warning' : 'autorenew'} size={15} className={task.status === 'COMPLETED' ? 'text-success' : 'text-primary'} />
          <span className="flex-1 min-w-0"><span className="block text-[12.5px] text-[#F0EEE9]">{actualTaskNames[type] ?? type}</span><span className="block mt-1 font-technical text-[11px] text-[#929CA5]">{task.id.slice(0, 12)}</span></span><span className="text-[11.5px] text-[#BBC0C5]">{actualStateNames[task.status] ?? task.status}</span>
        </summary><div className="mt-sm pt-sm border-t border-[#2B3136] flex flex-col gap-1 text-[12px] text-[#929CA5] break-all"><span className="inline-flex items-center gap-1">任务：{task.id}<CopyIdButton value={task.id} label="复制任务编号" /></span><span className="inline-flex items-center gap-1">输入：{task.inputVersionId ?? b.inputVersionId}<CopyIdButton value={task.inputVersionId ?? b.inputVersionId} label="复制输入版本编号" /></span>
          {task.createdAt && <span>创建：{new Date(task.createdAt).toLocaleString('zh-CN', { hour12: false })}</span>}
          {(task.errorCode || task.error_code) && <TaskFailureNotice code={task.errorCode || task.error_code} onRecover={() => recoverFailure(task.errorCode || task.error_code)} />}
          {type === 'REPAIR_MODEL' && ['COMPLETED', 'FAILED'].includes(task.status) && task.inputVersionId === b.inputVersionId && b.onFeedback && b.canFeedback &&
            <button type="button" className="live-btn secondary self-start" disabled={b.busy || b.hasActiveTask || b.planning || !!b.planningBlockedReason} onClick={() => b.onFeedback?.(task.id)}>依据检查改进方案</button>}
          {active && b.canOperate && <button type="button" disabled={b.busy || task.status === 'CANCEL_REQUESTED'} onClick={() => b.onCancelTask(task.id)} className="self-start mt-1 text-error hover:underline disabled:opacity-40">{task.status === 'CANCEL_REQUESTED' ? '等待执行端确认取消' : '请求取消任务'}</button>}
        </div>
      </details>;
    }
    return <>{notices}<section className={`${block} flex flex-col gap-1`}><span className="font-label text-[13px] text-[#F0EEE9]">{b.selectedCandidateTaskId ? '当前候选的执行记录' : '当前输入的执行记录'}</span>
      {current?.repairStage && current.status==='RUNNING' && <span role="status" className="text-caption text-primary">{progressCaption(current)}</span>}
      {b.onWatch && <button type="button" className="live-btn secondary" onClick={b.onWatch}><PlayCircle size={15}/>查看修复过程</button>}
    </section>
      {current ? record(current, true) : <p className={muted}>当前版本尚无执行记录。</p>}
      {(!!history.length || !!b.taskHistory?.controls) && <details key={current?.id ?? b.inputVersionId} className={block}><summary className="cursor-pointer text-[12px] text-text-secondary">历史任务{b.taskHistory?.total != null ? `（${b.taskHistory.total}）` : ''}</summary><div className="mt-2 flex flex-col gap-xs">{history.map(task => record(task, false))}{b.taskHistory?.controls}</div></details>}</>;
  }
  if (stage === 'review') return <>{notices}<section className="flex flex-col gap-1.5"><div className="flex justify-between items-center"><span className={muted}>同相机版本切换</span><button type="button" onClick={b.onOpenCompare} disabled={!b.hasCandidate} className="text-[11.5px] text-primary hover:underline disabled:opacity-40">双视口对比</button></div>
    <div className="grid grid-cols-2 gap-1.5">{[{ id: b.reviewSourceId ?? b.inputVersionId, label: b.reviewSourceId ? '修复前 · 缺臂' : '输入工作版本' }, { id: b.candidateVersionId, label: b.reviewSourceId ? '修复后 · 归位' : '真实候选' }].map(item => <button key={item.label} disabled={!item.id} onClick={() => item.id && b.onSelectVersion(item.id)} className={`h-[32px] rounded-[6px] border text-[12px] disabled:opacity-40 ${item.id === b.selectedVersionId ? 'bg-[#2C241A] border-[#EDB263]/60 text-[#EDB263]' : 'bg-[#171A1C] border-[#2B3136] text-[#929CA5]'}`}>{item.label}</button>)}</div>
    {b.reviewSourceId && <p className={muted}>前臂取自实扫参考。以下数据对比试拼网格与补缝后的结果。</p>}</section>
    {b.onReplay && <button type="button" className="live-btn secondary w-full" onClick={b.onReplay}><PlayCircle size={15}/>回放修复过程</button>}
    {b.hasCandidate && !b.decisionState && <p role="status" className="text-success text-[12px]">已送审，可查看修复前后对比。</p>}
    <ActualQualityEvidence quality={b.quality} />
    <RepairParameterEvidence approved parameters={b.executionParameters?.approvedParameters} options={b.executionParameters?.autoRecognition?.options} strategy={b.executionParameters?.draft?.strategy} />
    {b.canFeedback && b.feedbackTaskId && b.onFeedback && <button type="button" className="live-btn secondary"
      disabled={b.busy || b.hasActiveTask || b.planning} onClick={() => b.onFeedback?.(b.feedbackTaskId!)}>依据检查改进方案</button>}</>;
  const loop = b.analysis?.boundaryLoops.find(item => item.id === b.boundaryId);
  const meshScope = supportsTopologyCleanup(b.analysis) && !b.boundaryId;
  return <>{notices}
    {b.feedbackSummary && <p className="p-sm rounded-sm border border-border-subtle text-[12px] text-text-secondary">
      质量反馈草案 · 第 {b.feedbackSummary.round} / 2 轮 · 依据任务 {b.feedbackSummary.parentTaskId.slice(0, 8)} 的已保存检查。新草案仍需人工确认，效果以新候选实测为准。
    </p>}
    {b.readOnlyReason && <p className="p-sm rounded-[6px] border border-[#6D5836] bg-[#2A241A] text-[12px] text-warning leading-relaxed">{b.readOnlyReason}<button type="button" onClick={b.onFocusCurrent} className="block mt-1 text-primary hover:underline">切回当前输入版本</button></p>}
    {b.repairContext && <RepairContextPanel binding={b.repairContext} />}
    <section className="flex flex-col gap-1.5"><div className="flex items-center justify-between gap-xs"><span className={muted}>{b.repairContext ? '当前处理范围' : `选区上下文 · ${b.inputVersionId.slice(0, 8) || '待分析'}`}</span><button type="button" onClick={b.onOpenAnalysis} className="text-[11.5px] text-primary hover:underline">模型分析</button></div>
      <div className={`${block} flex flex-col gap-1`}><span className="text-[13px] text-[#F0EEE9]">{loop ? `${loop.id} · 实算待修复边界` : meshScope ? '整网格 · 退化面清理' : b.analysis ? '请选择实际边界' : '原始文件已接入'}</span><span className="text-[11.5px] text-[#929CA5]">{loop ? `${loop.edgeCount} 条开放边 · 周长 ${loop.perimeterMm.toFixed(2)} mm` : meshScope ? '当前分析允许移除已判定的退化面，并复查保留面与顶点。' : b.analysis ? '选择一条实际边界，再制定该区域的修复方案。' : '先完成真实网格分析，再制定修复方案'}</span></div>
      {!!b.analysis?.boundaryLoops.length && <div className="flex flex-wrap gap-1">{b.analysis.boundaryLoops.map(item => <button key={item.id} type="button" aria-pressed={b.boundaryId === item.id} disabled={!!b.readOnlyReason} onClick={() => b.onBoundaryChange(item.id)} className={`px-2 py-[3px] rounded-full font-technical text-[11px] border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${b.boundaryId === item.id ? 'bg-[#342B20] text-[#EDB263] border-[#EDB263]/40' : 'bg-[#141617] text-[#929CA5] border-[#2B3136] hover:text-[#F0EEE9]'}`}>{item.id} · {item.edgeCount} 边</button>)}</div>}
    </section>
    {b.analysis && <details className={`${block} text-[12px]`}><summary className="cursor-pointer text-[#BBC0C5]">实算分析 · {b.analysis.faceCount.toLocaleString()} 面 / {b.analysis.boundaryEdgeCount} 条开放边</summary><dl className="grid grid-cols-[auto_1fr] gap-x-sm gap-y-1 mt-2 text-[#929CA5]"><dt>输入尺寸 mm</dt><dd className="text-right font-technical">{b.analysis.bounds.dimensions.map(value => value.toFixed(2)).join(' × ')}</dd><dt>规范化顶点</dt><dd className="text-right">{b.analysis.vertexCount.toLocaleString()}</dd><dt>连通分量</dt><dd className="text-right">{b.analysis.connectedComponents}</dd><dt>非流形 / 退化面</dt><dd className="text-right">{b.analysis.nonManifoldEdgeCount} / {b.analysis.degenerateFaceCount}</dd></dl></details>}
    {b.analysis && <InputQualityPanel analysis={b.analysis} boundary={loop} />}
    {b.analysis?.warnings.map((warning, index) => <p key={index} className="text-[11.5px] text-[#BBC0C5] leading-relaxed px-sm py-1.5 rounded-[6px] bg-[#192128]/60 border border-[#34424C]">{actualWarningLabels[warning] ?? '存在需人工核对的网格情况，请查看分析报告。'}</p>)}
    <section className="flex flex-col gap-1.5"><label htmlFor="repair-goal-input" className={muted}>修复目标</label><textarea id="repair-goal-input" rows={3} value={b.goal} maxLength={2000} disabled={!b.canOperate || b.busy || b.planning || b.hasActiveTask} onChange={event => b.onGoalChange(event.target.value)} placeholder={meshScope ? '例如：清理退化面，保留有效三角面及全部顶点…' : '描述待补部分、必须保留的开口和形状依据…'} className="studio-prompt-input" />{b.templates && <StudioTemplateControls binding={b.templates} />}</section>
    <section className="flex flex-col gap-1.5"><span className={muted}>约束摘要</span><div className="flex flex-wrap gap-1.5"><span className="h-[28px] px-2.5 rounded-full border border-[#69737C] bg-[#24282B] text-[#F0EEE9] text-[12px] inline-flex items-center gap-1"><AppIcon name="check" size={12} className="text-success" />原始文件只读</span><span className="h-[28px] px-2.5 rounded-full border border-[#33393E] bg-[#171A1C] text-[#BBC0C5] text-[12px] inline-flex items-center">{meshScope ? '仅清理退化面' : '仅补选定边界'}</span></div><p className="text-[11.5px] text-[#929CA5]">保护区绘制尚未开放；输入顶点和面是否保留，以独立质量报告为准。</p></section>
    {b.planning ? <div className={`${block} flex items-center gap-2 text-[12px] text-[#EDB263]`}><AppIcon name="autorenew" size={15} className="animate-spin" />正在基于真实分析生成结构化方案</div> : b.draft ? <section className={`${block} flex flex-col gap-1.5`}>
      <div className="flex justify-between gap-sm items-center"><span className="font-label text-[13px] text-[#F0EEE9]">{actualMethodNames[b.draft.strategy] ?? b.draft.strategy}</span><span className="font-technical text-[11px] text-[#EDB263]">{b.planStatus === 'APPROVED' ? '已确认' : '草案'}</span></div>
      <PlanDraftSummary draft={b.draft} boundaryId={b.boundaryId} stale={planStale} status={b.planStatus} onOpenTrace={b.onOpenConsole} />
      <RepairParameterEvidence parameters={b.draft.parameters} options={b.parameterOptions} strategy={b.draft.strategy} modelPlanned />
      {planStale && <p className="text-[12px] text-warning">输入、目标或边界已变化，请重新生成方案。</p>}
      {b.draft.strategy === 'manual_review' && <p className="text-[12px] text-warning">当前证据不足，需要人工复核。该草案不能直接执行，可补充目标后重新规划。</p>}
      {b.draft.strategy === 'freeform_patch_v1' && b.freeformValues && b.onFreeformChange && <section className={`${block} flex flex-col gap-2`}>
        <span className="text-[12px] text-text-primary">局部自由曲面 · 可调约束</span>
        <p className={muted}>仅拟合缺口周围已观测表面，不移动保留区域。调整后需重新确认；留出容差不代表缺失区真实误差。</p>
        {([
          { key: 'smoothing', label: '拟合平滑强度', min: 0, max: .1, step: .001 },
          { key: 'maxDeviationMm', label: '观测留出容差（mm）', min: .01, max: 2, step: .01 },
          { key: 'targetEdgeMm', label: '补片目标边长（mm）', min: .2, max: 10, step: .2 },
        ] as const).map(item => <label key={item.key} className="flex flex-col gap-1 text-[11.5px] text-text-secondary">{item.label}
          <input type="number" aria-label={item.label} className={field} min={item.min} max={item.max} step={item.step}
            value={b.freeformValues?.[item.key] ?? ''} disabled={!b.canOperate || b.busy || !!b.readOnlyReason || b.planStatus !== 'DRAFT'}
            onChange={event => b.freeformValues && b.onFreeformChange?.({ ...b.freeformValues, [item.key]: event.target.value })} />
        </label>)}
      </section>}
      {b.draft.strategy === 'radial_shell_patch_v1' && <div className={`${block} flex flex-col gap-1 text-[12px]`}>
        <span>成对内外壳范围：{radialBoundaryPair(b.draft.parameters)?.join(' + ') ?? '范围无效'}</span>
        <span className={muted}>确认后将同时处理这两条缺损边界；其他开口不自动并入。仅适用已通过实测的规则环向结构。</span>
      </div>}
      {b.executionBlockedReason && <p className="text-[12px] text-warning">{b.executionBlockedReason}</p>}
      {b.draft.strategy === 'local_symmetry_patch_v1' && <p className="p-sm rounded-sm border border-border-subtle text-[12px] text-warning">研究用途 · 推测补建。只复制局部已观测对应部件并调整新增连接区，不证明真实物体整体对称或已达到精细原貌还原。候选需按研究用途评审。</p>}
      {b.draft.strategy === 'local_symmetry_patch_v1' && !b.measuredPlane && b.donor && b.canOperate && !b.readOnlyReason && b.planStatus === 'DRAFT' && <section className={`${block} flex flex-col gap-xs text-[12px]`}>
        <span className={muted}>完好部件参照</span>
        <button type="button" className={field} aria-pressed={b.donor.picking} disabled={b.busy || b.currentVersionKind !== 'CANONICAL'}
          onClick={b.donor.pick}>{b.donor.picking ? '取消点选' : b.donor.point ? '重新点选参照点' : '在模型上点选参照点'}</button>
        {b.donor.picking && <span role="status">点击缺损对侧的完好部件表面。</span>}
        {b.donor.point && <><span>点位（mm） {b.donor.point.map(value => value.toFixed(2)).join(' / ')}</span>
          {b.donor.issue && <span role="alert" className="text-warning">{b.donor.issue}</span>}
          <label>搜索半径（mm）<input aria-label="参照搜索半径" className={field} type="number" min=".01" max="1000" step="any"
            value={b.donor.radius} onChange={event => b.donor?.changeRadius(event.target.value)} /></label>
          <button type="button" className={muted} onClick={b.donor.clear}>清除参照点</button></>}
      </section>}
      {requiresConfirmedSymmetryPlane(b.draft.strategy) && !b.readOnlyReason && <div className="border-t border-[#2B3136] pt-sm flex flex-col gap-1.5">
        <span className={muted}>{b.measuredPlane ? '使用方案中的实测对应平面与参照区域' : '人工确认的对应平面'}</span>
        {!b.measuredPlane && <div className="grid grid-cols-2 gap-xs"><StudioSelect aria-label="指向缺失侧的法向" value={b.planeNormal} disabled={!b.canOperate} onValueChange={b.onPlaneNormalChange} className={field} options={['X+', 'X-', 'Y+', 'Y-', 'Z+', 'Z-'].map(value => ({ value, label: value }))} /><input aria-label="对称平面偏移毫米" type="number" step="any" disabled={!b.canOperate} value={b.planeOffset} onChange={event => b.onPlaneOffsetChange(event.target.value)} className={field} /></div>}
        <label className="flex gap-2 text-[12px] text-[#BBC0C5]"><input type="checkbox" className="accent-[#EDB263] mt-1" checked={b.symmetryConfirmed} disabled={!b.canOperate} onChange={event => b.onSymmetryConfirmedChange(event.target.checked)} />我已核实对应平面与缺失侧方向。</label></div>}
      <label className="flex items-start gap-2 text-[12px] text-[#BBC0C5] mt-1"><input type="checkbox" className="accent-[#EDB263] mt-1 shrink-0" checked={b.confirmed} disabled={!b.canOperate || planStale || b.draft.strategy === 'manual_review'} onChange={event => b.onConfirmedChange(event.target.checked)} /><span>{b.draft.strategy === 'topology_cleanup_v1' ? '我确认移除已判定的退化面，保留有效面及顶点；候选仍需人员评审。' : '我确认上述前提、选定边界及处理范围；候选仍需人员评审。'}</span></label>
    </section> : <p className="text-[12px] text-[#929CA5]">尚未生成方案。规划只读取实算摘要，不提前生成或展示虚构补片。</p>}
    <section className="flex flex-col gap-1"><button type="button" onClick={() => setAdvanced(value => !value)} aria-expanded={advanced} className="py-1 flex justify-between items-center text-[11.5px] text-[#929CA5] hover:text-[#F0EEE9] transition-colors"><span>高级参数、执行位置与数据去向</span><AppIcon name="chevron_down" size={13} className={`transition-transform duration-150 ${advanced ? 'rotate-180' : ''}`} /></button>
      <AnimatePresence initial={false}>{advanced && <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }} className="overflow-hidden"><div className={`${block} flex flex-col gap-1.5 text-[12px]`}><div className="flex justify-between"><span className="text-[#929CA5]">几何执行</span><span>本机 CPU Worker</span></div><div className="flex justify-between gap-sm"><span className="text-[#929CA5]">规划数据</span><span>分析、目标、选区、参考与模板来源（不传图片字节）</span></div><div className="flex justify-between"><span className="text-[#929CA5]">费用</span><span className="text-[#929CA5]">{preset ? '预置方案不计费' : '未获供应商费用回传'}</span></div><button type="button" onClick={b.onOpenFiles} className="text-primary text-left">查看输入文件与版本</button>{b.onOpenConsole && <button type="button" onClick={b.onOpenConsole} className="text-primary text-left">Agent 运行台 · 全局只读诊断</button>}</div></motion.div>}</AnimatePresence>
    </section>
  </>;
}

function ActualStudioActions({ binding: b, stage, planStale }: { binding: StudioBackendBinding; stage: WorkbenchStage; planStale: boolean }) {
  const primary = 'w-full h-[38px] px-md rounded-[6px] btn-primary-craft font-label text-[13px] font-medium inline-flex items-center justify-center gap-xs disabled:opacity-45 disabled:cursor-not-allowed';
  const executeReady = b.draft && b.planStatus === 'DRAFT' && !planStale && b.draft.strategy !== 'manual_review';
  const meshScope = supportsTopologyCleanup(b.analysis) && !b.boundaryId;
  const validScope = b.draft?.strategy === 'multi_boundary_patch_v1' ? b.batchSaved : b.draft?.strategy === 'topology_cleanup_v1' ? meshScope : !!b.boundaryId;
  const canExecuteNow = b.canOperate && !b.planningBlockedReason && !b.executionBlockedReason && !b.busy && !b.hasActiveTask && b.confirmed && validScope &&
    !(b.draft?.strategy === 'local_symmetry_patch_v1' && !b.measuredPlane && b.donor?.issue) &&
    (!requiresConfirmedSymmetryPlane(b.draft?.strategy) || b.symmetryConfirmed && Number.isFinite(Number(b.planeOffset)));
  if (stage === 'plan' && b.projectReadOnlyReason) return <p className="text-[11.5px] leading-relaxed text-warning">{b.projectReadOnlyReason}</p>;
  if (stage === 'plan' && b.readOnlyReason) return <div className="flex flex-col gap-1.5"><button type="button" onClick={b.onFocusCurrent} className={primary}>切回当前输入版本</button><span className="text-[11.5px] text-[#929CA5]">当前所选版本只读，不会据此执行另一版本的方案。</span></div>;
  const pendingText = b.submitting === 'repair' ? '正在提交修复…'
    : b.repairState === 'QUEUED' ? '修复任务排队中'
    : b.repairState === 'RUNNING' ? '正在执行修复…'
    : b.repairState === 'CANCEL_REQUESTED' ? '正在取消修复…'
    : b.submitting === 'plan' ? '正在提交方案…'
    : b.planning ? '正在生成方案…' : '';
  if (stage !== 'review' && pendingText) return <button type="button" disabled aria-busy="true" className={primary}><AppIcon name="autorenew" size={15} className="animate-spin motion-reduce:animate-none" />{pendingText}</button>;
  if (stage === 'run' && b.analysis && !b.hasActiveTask && !b.hasCandidate && !b.analysisFailure) {
    return <button type="button" className={primary} onClick={b.onFocusCurrent}>返回修复方案</button>;
  }
  return <div className="flex flex-col gap-1.5">
    {stage === 'plan' ? !b.analysis ? <button type="button" disabled={b.busy || b.analysisRunning || !b.canOperate} onClick={b.onAnalyze} className={primary}>{b.analysisRunning ? '正在分析网格' : '开始真实网格分析'}</button> :
      executeReady ? <button type="button" disabled={!canExecuteNow} onClick={b.onExecute} className={primary}>确认方案并执行</button> :
        <button type="button" disabled={!b.canOperate || !!b.planningBlockedReason || b.busy || b.hasActiveTask || b.planning || !b.goal.trim() || (!b.boundaryId && !meshScope && !b.batchSaved)} onClick={b.onGenerate} className={primary}><AppIcon name="auto_fix_high" size={15} />{b.planning ? '正在生成方案…' : b.draft ? '重新生成方案' : '生成修复方案'}</button> :
      stage === 'review' && b.onMakeExhibit ? <><button type="button" className={primary} onClick={b.onMakeExhibit}>{b.hasExhibitDraft?'继续创作':'制作展示版本'}</button><button type="button" className="live-text-button" onClick={b.onOpenCompare}>查看评审记录</button></> :
      <button type="button" disabled={!b.hasCandidate} onClick={b.onOpenCompare} className={primary}>{b.hasCandidate ? '对比与评审候选' : '等待真实计算产物'}</button>}
    <div className="flex justify-between gap-sm text-[11.5px] pt-0.5"><span className="text-[#929CA5]">{b.decisionState === 'ADOPT' ? '该结果已采用归档，决定只读' : b.decisionState === 'REJECT' ? '该候选已驳回，决定只读' : b.readOnlyReason ? '当前版本只读' : !b.canOperate ? '当前角色仅可查看' : b.inputVersionId ? `绑定输入 ${b.inputVersionId.slice(0, 8)}` : '等待网格分析'}</span>{stage === 'plan' && <button type="button" onClick={b.onSaveGoal} className="text-[#BBC0C5] hover:text-[#F0EEE9]">保留本机草稿</button>}</div>
    {stage === 'plan' && b.planningBlockedReason && <p className="text-[11px] text-warning">{b.planningBlockedReason}</p>}
    {stage === 'plan' && executeReady && <button type="button" disabled={b.busy || b.hasActiveTask || !b.canOperate || !!b.planningBlockedReason} onClick={b.onGenerate} className="text-[11.5px] text-[#929CA5] hover:text-primary">重新生成方案</button>}
  </div>;
}

/** Real evidence uses the original report-card typography; no inferred truth metrics. */
export function ActualQualityEvidence({ quality }: { quality: QualityReport | null }) {
  const labels: Record<string, string> = { zero_area_face_cleanup: '退化面清理', closed_manifold_export: '导出闭合拓扑', observed_geometry_preserved: '保留区域检查', boundary_reduced: '目标边界检查',
    nonmanifold_and_winding: '非流形与绕序', duplicate_triangles: '重复三角面', shape_accuracy: '缺失形状真实误差', self_intersection_wall_thickness: '自交与壁厚' };
  if (!quality) return <p className="text-[12px] text-[#929CA5]">尚无已发布的候选质量报告。</p>;
  return <section className="p-md rounded-[8px] bg-[#171A1C] border border-[#2B3136] flex flex-col gap-2 text-[12px]">
    <span className="font-label text-[12.5px] text-[#F0EEE9]">独立检查证据</span>
    {quality.fit?.donorProvenance && <section className="rounded-sm border border-border-subtle p-sm text-text-secondary">
      <h4 className="text-text-primary">完好部件参照来源</h4>
      <p>输入模型点位（mm） {quality.fit.donorProvenance.selection.centerMm.map(x => x.toFixed(2)).join(' / ')}</p>
      <p>搜索半径 {quality.fit.donorProvenance.selection.radiusMm} mm，命中 {quality.fit.donorProvenance.selectionHitFaceCount} 面，取用连通部件 {quality.fit.donorProvenance.selectedClippedFaceCount} 面。</p>
      <details><summary>参照几何 SHA-256</summary><span className="inline-flex items-center gap-1 mt-1"><code className="break-all">{quality.fit.donorProvenance.selectedReflectedGeometrySha256}</code><CopyIdButton value={quality.fit.donorProvenance.selectedReflectedGeometrySha256} label="复制 SHA-256" /></span></details>
    </section>}
    {quality.reconstructionMode === 'RESEARCH_HYPOTHESIS' && <p className="text-warning">研究用途推测补建；归档保存的是该方法、输入、结果和人员决定，不代表精细原貌还原验收。</p>}
    <div className="flex justify-between gap-sm"><span className="text-[#929CA5]">拓扑开放边界</span><span className="font-technical text-[#BBC0C5]">{quality.before.boundaryEdgeCount ?? '—'} → {quality.after.boundaryEdgeCount ?? '—'}</span></div>
    <div className="flex justify-between gap-sm"><span className="text-[#929CA5]">原始顶点最大位移</span><span className="font-technical text-[#BBC0C5]">{quality.observedVerticesMaxDeltaMm === 0 ? '0' : Number(quality.observedVerticesMaxDeltaMm.toPrecision(4)).toString()} mm</span></div>
    {quality.strategy === 'multi_boundary_patch_v1' ? <>
      <div className="flex justify-between gap-sm"><span>已修复边界</span><span>{quality.multiBoundaryPatch?.closedBoundaryLoopIds?.join('、') || '—'}</span></div>
      {!!quality.multiBoundaryPatch?.preservedOpeningIds?.length && <div className="flex justify-between gap-sm"><span>已保留开口</span><span>{quality.multiBoundaryPatch.preservedOpeningIds.join('、')}</span></div>}
      <div className="flex justify-between gap-sm"><span>新增补片</span><span>{quality.patchFaceCount} 面</span></div>
      <div className="flex justify-between gap-sm"><span>移除退化面</span><span>{quality.multiBoundaryPatch?.removedDegenerateFaceCount ?? '—'} 面</span></div>
      <div className="flex justify-between gap-sm"><span>原有效面 / 原顶点</span><span>{quality.multiBoundaryPatch?.retainedFacesPreserved ? '已保留' : '待核验'} / {quality.multiBoundaryPatch?.allVerticesPreserved ? '已保留' : '待核验'}</span></div>
    </> : quality.strategy === 'topology_cleanup_v1' ? <>
      <div className="flex justify-between gap-sm"><span>清理的退化面</span><span>{quality.topologyCleanup?.removedFaceCount ?? '—'} 面</span></div>
      <div className="flex justify-between gap-sm"><span>非流形边</span><span>{quality.before.nonManifoldEdgeCount ?? '—'} → {quality.after.nonManifoldEdgeCount ?? '—'}</span></div>
      <div className="flex justify-between gap-sm"><span>保留面 / 全部顶点</span><span>{quality.topologyCleanup?.retainedFacesPreserved ? '已保留' : '待核验'} / {quality.topologyCleanup?.allVerticesPreserved ? '已保留' : '待核验'}</span></div>
    </> : <><div className="flex justify-between gap-sm"><span className="text-[#929CA5]">原始面保留</span><span className={quality.observedFacesPreserved ? 'text-success' : 'text-error'}>{quality.observedFacesPreserved ? '已保留' : '未通过'}</span></div>
    <div className="flex justify-between gap-sm"><span className="text-[#929CA5]">新增补片</span><span className="font-technical text-[#BBC0C5]">{quality.patchFaceCount} 面</span></div></>}
    {quality.localPatchQuality && <>
      {quality.localPatchQuality.seam && <div className="flex justify-between gap-sm"><span className="text-text-muted">接缝法向夹角 P95</span><span className="font-technical">{quality.localPatchQuality.seam.normalAngleDegrees.p95?.toFixed(2) ?? '—'}°</span></div>}
      {quality.localPatchQuality.perLoop?.map(loop => <div key={loop.boundaryLoopId} className="flex justify-between gap-sm"><span className="text-text-muted">{loop.boundaryLoopId} 接缝法向夹角 P95</span><span className="font-technical">{loop.seam?.normalAngleDegrees.p95?.toFixed(2) ?? '—'}°</span></div>)}
      {(quality.localPatchQuality.seam?.reviewRecommended || quality.localPatchQuality.perLoop?.some(loop => loop.seam?.reviewRecommended)) && <p className="text-warning">接缝变化较大，请对比观察；夹角不是原貌误差。</p>}
      <div className="flex justify-between gap-sm"><span className="text-text-muted">新增面局部交叉</span><span className="font-technical">{quality.localPatchQuality.localIntersection.status === 'PASS' ? '范围内通过' : quality.localPatchQuality.localIntersection.status === 'FAIL' ? '发现交叉' : '未完整检查'}</span></div>
      <p className="text-[11px] text-text-muted">检测 {quality.localPatchQuality.localIntersection.testedPairCount.toLocaleString()} 对非相邻面；排除共享顶点及原面之间的检查。</p>
      {quality.localPatchQuality.sampledClearance && <><div className="flex justify-between gap-sm"><span className="text-text-muted">采样邻面间距最小值</span><span className="font-technical">{quality.localPatchQuality.sampledClearance.distanceMm?.min?.toFixed(3) ?? '—'} mm</span></div>
      <p className="text-[11px] text-text-muted">仅对补片中心采样与有限邻面测距，不是全局最小间距或壁厚。</p></>}
    </>}
    {quality.appearance?.texturesPreserved && quality.strategy !== 'topology_cleanup_v1' && <>
      <div className="flex justify-between gap-sm"><span className="text-[#929CA5]">已有贴图与UV</span><span className="text-success">已保留</span></div>
      <div className="flex justify-between gap-sm"><span className="text-[#929CA5]">补片外观</span><span className="text-warning">邻域或对称先验推断</span></div>
      <p className="text-[11.5px] text-[#929CA5] leading-relaxed">补片纹理为推断外观，不代表缺失部分原始纹理。</p>
    </>}
    {quality.checks.filter(check => !['shape_accuracy','self_intersection_wall_thickness','global_self_intersection','sampled_wall_thickness'].includes(check.id)).map(check => <div key={check.id} className="pt-2 border-t border-[#2B3136]"><div className="flex justify-between gap-sm"><span className="text-[#BBC0C5]">{labels[check.id] ?? check.id}</span><span className={`shrink-0 ${check.status === 'PASS' ? 'text-success' : check.status === 'FAIL' ? 'text-error' : 'text-warning'}`}>{check.status === 'PASS' ? '通过' : check.status === 'FAIL' ? '未通过' : '未检查'}</span></div><p className="mt-1 text-[11.5px] text-[#929CA5] leading-relaxed">{check.message}</p></div>)}
    <IndependentGeometryEvidence quality={quality}/>
    <p className="pt-1.5 border-t border-[#262B30] text-[11.5px] text-warning leading-relaxed">请结合用途、可接受误差和参考资料复核补建形状。</p>
  </section>;
}

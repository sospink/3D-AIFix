/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { canAdopt, canCreateAsset, canExecute, canReview, completeDemoRun, isPlanCurrent, normalizedBounds, planFingerprint, readRoute } from '../domain/workflow';
import { bindLocalModel } from '../three/localModels';
import { DEMO_SESSION_KEY, encodeDemoSession, loadDemoSession } from '../demo/session';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { TopNavBar } from '../components/NavShell';
import {
  ArchiveConfirmModal,
  CommandPaletteModal,
  HelpModal,
  ReportModal,
} from '../components/StudioModals';
import {
  IMAGE_URLS,
  INITIAL_ARCHIVES,
  INITIAL_ASSETS,
  INITIAL_IMPORT_STATE,
  INITIAL_RUN,
} from '../demo/fixtures';
import { WorkspacePages } from '../features/workspace/WorkspacePages';
import { AssetLibraryPage } from '../features/assets/AssetLibraryPage';
import { ImportWizardPage } from '../features/import/ImportWizardPage';
import { AnalysisPage } from '../features/analysis/AnalysisPage';
import { StudioPage, StudioSessionState } from '../features/studio/StudioPage';
import { RunDetailPage } from '../features/jobs/RunDetailPage';
import { ComparePage } from '../features/review/ComparePage';
import {
  CameraPose,
  DEFAULT_STUDIO_CAMERA,
  isCompactViewportHeight,
} from '../three/viewportMath';
import {
  ArchiveRecord,
  Asset,
  AssetsFilterState,
  ImportWizardState,
  RepairRun,
  ScreenId,
} from '../types';

function getInitialScreen(): ScreenId { return readRoute(window.location.search).screen; }

function getInitialStudioSession(): StudioSessionState {
  const params =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const panelParam = params?.get('panel');
  const stageParam = params?.get('stage');
  const isNarrow = typeof window !== 'undefined' && window.innerWidth < 1280;

  // Per DESIGN.md: expanded on >= 1280px by default (or via ?panel=expanded),
  // collapsed on < 1280px (e.g. 1024x600) or via ?panel=collapsed for S08 Browse Mode
  const agentPanelOpen =
    panelParam === 'collapsed'
      ? false
      : panelParam === 'expanded'
      ? true
      : !isNarrow;

  const stage = 'plan';

  return {
    interactionMode: agentPanelOpen ? 'select' : 'orbit',
    wireframeEnabled: false,
    patchOnly: false,
    patchOpacityPct: 64,
    measureEnabled: false,
    selectedRegion: agentPanelOpen ? 'R-01' : null,
    stage,
    versionTrack: 'p03',
    agentPanelOpen,
    planStale: false,
  };
}

export default function App() {
  const [currentScreen, setScreen] = useState<ScreenId>(getInitialScreen);
  const [currentProject, setCurrentProject] = useState<string>('日用品修复验证');
  const [assets, setAssets] = useState<Asset[]>(() => loadDemoSession()?.assets ?? INITIAL_ASSETS.map((asset) => {
    const snapshot = planFingerprint(asset);
    const ready = asset.id === 'LID-001' || asset.id === 'CONTROL-004';
    return { ...asset, sourceType: '设计示意' as const, demoFailure: asset.id === 'CONTROL-004',
      planSnapshot: snapshot, candidateReady: ready,
      statusLabel: asset.status === 'rejected' ? '示例反例已驳回' : ready ? '示例候选 · 待评审' : asset.statusLabel,
      candidatePlanSnapshot: ready ? snapshot : undefined,
      candidateInputVersion: ready ? asset.version : undefined };
  }));
  const [selectedAssetId, setSelectedAssetId] = useState<string>(() =>
    readRoute(window.location.search).assetId ?? 'HOLDER-002');
  const [wizard, setWizard] = useState<ImportWizardState>(INITIAL_IMPORT_STATE);
  const [activeRun, setActiveRun] = useState<RepairRun>(() => loadDemoSession()?.activeRun ?? ({
    ...INITIAL_RUN, planSnapshot: planFingerprint(INITIAL_ASSETS[0]),
  }));
  const [archives, setArchives] = useState<ArchiveRecord[]>(() => loadDemoSession()?.archives ?? INITIAL_ARCHIVES);

  // Persisted Spatial Studio Session & Camera Pose across route transitions
  const [sharedCameraPose, setSharedCameraPose] = useState<CameraPose>(DEFAULT_STUDIO_CAMERA);
  const [studioSessions, setStudioSessions] = useState<Record<string, StudioSessionState>>(() => loadDemoSession()?.studioSessions ?? {});

  // Persisted S04 Asset Library Filters across route transitions
  const [assetsFilters, setAssetsFilters] = useState<AssetsFilterState>({
    searchQuery: '',
    projectFilter: '全部项目',
    sourceFilter: '全部来源',
    statusFilter: '全部状态',
    viewMode: 'grid',
  });

  // Responsive viewport flags (handles 1512x740 short Mac & 1024x600 compact screens)
  const [compactHeight, setCompactHeight] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isCompactViewportHeight(window.innerHeight) : false
  );
  const [narrowWidth, setNarrowWidth] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1280 : false
  );

  const [reportOpen, setReportOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [notice, setNotice] = useState('');

  const selectedAsset = assets.find((a) => a.id === selectedAssetId) ?? assets[0];
  const runAsset = assets.find((a) => a.id === activeRun.assetId);
  const sessionBase = studioSessions[selectedAsset.id] ?? getInitialStudioSession();
  const studioSession = { ...sessionBase, planStale: !isPlanCurrent(selectedAsset) };
  const sessionRun = activeRun.assetId === selectedAsset.id ? activeRun : {
    ...INITIAL_RUN, id: '尚无执行记录', assetId: selectedAsset.id,
    assetTitle: selectedAsset.displayTitle, status: 'cancelled' as const,
    elapsedSeconds: 0, stages: [],
  };
  useEffect(() => {
    try { window.sessionStorage.setItem(DEMO_SESSION_KEY,
      encodeDemoSession({ assets, activeRun, archives, studioSessions })); }
    catch { /* Storage may be disabled; keep the current in-memory session usable. */ }
  }, [assets, activeRun, archives, studioSessions]);

  const updateRoute = (screen: ScreenId, assetId: string, replace = false) => {
    const url = new URL(window.location.href);
    url.searchParams.set('screen', screen);
    url.searchParams.set('asset', assetId);
    url.searchParams.delete('stage');
    if (screen === 's09') url.searchParams.set('run', activeRun.id);
    else url.searchParams.delete('run');
    url.hash = '';
    window.history[replace ? 'replaceState' : 'pushState']({}, '', url);
  };
  const navigate = (screen: ScreenId, assetId = selectedAssetId) => {
    if (screen === 's09') assetId = activeRun.assetId;
    const asset = assets.find((item) => item.id === assetId);
    if (!asset) { setNotice('该本地资产不在当前会话中，请重新导入文件。'); screen = 's04'; assetId = assets[0].id; }
    if (screen === 's10' && asset && !canReview(asset)) {
      setNotice('当前输入尚无可评审候选，请先完成示例执行或查看模型。');
      screen = 's08';
    }
    if (screen.startsWith('s05-') && Number(screen.slice(-1)) >= 3 &&
        (!wizard.parsedModel || (screen === 's05-4' && !wizard.unitConfirmed))) screen = 's05-2';
    setSelectedAssetId(assetId);
    setScreen(screen);
    updateRoute(screen, assetId);
  };
  const setCurrentScreen = (screen: ScreenId) => navigate(screen);

  useEffect(() => {
    const restore = () => {
      const route = readRoute(window.location.search);
      let assetId = route.screen === 's09' ? activeRun.assetId : route.assetId ?? 'HOLDER-002';
      const asset = assets.find((item) => item.id === assetId);
      let screen = route.screen;
      if (screen === 's09' && route.runId && route.runId !== activeRun.id) {
        screen = 's14'; setNotice('该运行记录不在当前演示会话中，请从任务列表选择。');
      }
      if (!asset) { screen = 's04'; assetId = assets[0].id; setNotice('本地模型仅存于本次会话，刷新后请重新导入。'); }
      if (screen === 's10' && asset && !canReview(asset)) screen = 's08';
      if (screen.startsWith('s05-') && Number(screen.slice(-1)) >= 3 && !wizard.parsedModel) screen = 's05-2';
      setScreen(screen); setSelectedAssetId(assetId);
      updateRoute(screen, assetId, true);
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [assets, activeRun.id, wizard.parsedModel]);

  useEffect(() => {
    const route = readRoute(window.location.search);
    if (!assets.some((asset) => asset.id === selectedAssetId)) {
      setScreen('s04'); setSelectedAssetId(assets[0].id);
      updateRoute('s04', assets[0].id, true);
      setNotice('本地模型仅存于本次会话，刷新后请重新导入。');
    } else if (route.screen === 's09') {
      setSelectedAssetId(activeRun.assetId);
      if (route.runId && route.runId !== activeRun.id) {
        setScreen('s14'); setNotice('该运行记录不在当前演示会话中，请从任务列表选择。');
        updateRoute('s14', activeRun.assetId, true);
      }
    } else if (route.screen === 's10' && !canReview(selectedAsset)) {
      setScreen('s08'); updateRoute('s08', selectedAsset.id, true);
    }
    if (currentScreen.startsWith('s05-') && Number(currentScreen.slice(-1)) >= 3) {
      setScreen('s05-2'); updateRoute('s05-2', selectedAsset.id, true);
    }
  }, []);

  useEffect(() => {
    const handleResize = () => {
      setCompactHeight(isCompactViewportHeight(window.innerHeight));
      setNarrowWidth(window.innerWidth < 1280);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Global Cmd+K / Ctrl+K listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
      } else if (e.key === 'Escape') {
        setCommandPaletteOpen(false);
        setReportOpen(false);
        setArchiveConfirmOpen(false);
        setHelpOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Tick elapsed seconds while run is active (persists even when user switches to Assets)
  useEffect(() => {
    if (activeRun.status !== 'running') return;
    const timer = window.setInterval(() => {
      setActiveRun((prev) => {
        if (prev.status !== 'running') return prev;
        return { ...prev, elapsedSeconds: prev.elapsedSeconds + 1 };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeRun.status]);

  const handleUpdateStudioSession = (patch: Partial<StudioSessionState>) => {
    if ((patch.stage === 'review' || patch.versionTrack === 'v03') && !canReview(selectedAsset)) {
      setNotice('候选尚未就绪，不能切换到检查与采用。'); return;
    }
    if (patch.stage === 'run' && activeRun.assetId !== selectedAsset.id) {
      setNotice('当前资产尚无执行记录。'); return;
    }
    if (patch.planStale === false && !isPlanCurrent(selectedAsset)) {
      setAssets((prev) => prev.map((asset) => asset.id === selectedAsset.id
        ? { ...asset, planSnapshot: planFingerprint(asset), assumptionConfirmed: false,
            candidateReady: false, reviewerComment: '' } : asset));
    }
    setStudioSessions((prev) => ({ ...prev, [selectedAsset.id]: {
      ...(prev[selectedAsset.id] ?? getInitialStudioSession()), ...patch,
    } }));
  };

  const handleUpdateAssetsFilters = (patch: Partial<AssetsFilterState>) => {
    setAssetsFilters((prev) => ({ ...prev, ...patch }));
  };

  const handleSelectProject = (projectName: string) => {
    setCurrentProject(projectName);
    setAssetsFilters((prev) => ({ ...prev, projectFilter: projectName }));
  };

  const handleSelectAssetAndNavigate = (assetId: string, screen: ScreenId) => {
    navigate(screen, assetId);
  };

  const handleUpdateAsset = (assetId: string, patch: Partial<Asset>) => {
    setAssets((prev) => prev.map((a) => {
      if (a.id !== assetId) return a;
      const next = { ...a, ...patch };
      if (planFingerprint(next) !== planFingerprint(a)) {
        next.candidateReady = false; next.assumptionConfirmed = false;
      }
      return next;
    }));
  };

  const handleUpdateWizard = (patch: Partial<ImportWizardState>) => {
    setWizard((prev) => ({ ...prev, ...patch }));
  };

  const handleCreateAsset = (goToAnalysis: boolean) => {
    if (!canCreateAsset(wizard) || !wizard.parsedModel) { setNotice('请先选择模型并核对单位。'); return; }
    const model = wizard.parsedModel;
    const name = wizard.assetName.trim();
    const id = `LOCAL-${crypto.randomUUID().slice(0, 8)}`;
    const bbox = normalizedBounds(model.bounds, wizard.unit, wizard.upAxis);
    bindLocalModel(id, model.id, wizard.upAxis);
    const newAsset: Asset = {
      ...INITIAL_ASSETS[0],
      id, localModelId: model.id, candidateReady: false, candidateVersion: '',
      planSnapshot: undefined, candidatePlanSnapshot: undefined,
      candidateInputVersion: undefined, assumptionConfirmed: false,
      name,
      displayTitle: `${name} · ${id}`,
      project: wizard.project,
      sourceType: wizard.sourceType,
      device: wizard.device || '未知设备',
      operator: wizard.operator || '林工',
      version: 'v01',
      dimensionsSummary: `${bbox.x.toFixed(2)} × ${bbox.y.toFixed(2)} × ${bbox.z.toFixed(2)} mm`,
      bbox, faceCount: model.faceCount, edgeCount: 0, connectedComponents: 0,
      nonManifoldEdges: 0, references: [], reviewerComment: '',
      reportId: '', methodName: '待分析', planId: '', repairGoal: '',
      planRationale: '真实文件预览已就绪，修复服务尚未接入。',
      planAssumption: '尚未生成方案', agentSuggestion: '尚未执行缺损和拓扑分析。',
      damagedImageUrl: '', repairedImageUrl: '',
      status: 'boundary_pending',
      statusLabel: '已解析 · 待分析',
      actionLabel: '查看模型',
      targetScreen: 's07',
    };

    setAssets((prev) => [newAsset, ...prev]);
    setSelectedAssetId(newAsset.id);
    setScreen(goToAnalysis ? 's07' : 's04');
    updateRoute(goToAnalysis ? 's07' : 's04', id);
    setWizard({ ...INITIAL_IMPORT_STATE, files: [] });
  };

  const handleStartRun = (asset: Asset, stayInWorkbench = false) => {
    if (!canExecute(asset)) { setNotice('请先确认有效方案与前提；本地文件尚未接入修复算法。'); return; }
    if (activeRun.status === 'running' && activeRun.assetId !== asset.id) {
      setNotice('另一个示例流程正在运行，请先完成或取消。'); return;
    }
    setActiveRun({
      id: `demo-${crypto.randomUUID().slice(0, 8)}`, isDemo: true,
      planSnapshot: asset.planSnapshot,
      assetId: asset.id,
      assetTitle: asset.displayTitle,
      planId: `plan-${asset.planId}`,
      inputVersion: asset.version,
      candidateFile: `candidate-${asset.candidateVersion}.glb`,
      executionLocation: '示例流程 · 未运行算法',
      elapsedSeconds: 0,
      status: 'running',
      stages: INITIAL_RUN.stages.map((s) => ({ ...s,
        detail: `演示步骤：${s.title} · ${asset.displayTitle} · 输入 ${asset.version}；未执行算法`,
      })),
    });
    setStudioSessions((prev) => ({ ...prev, [asset.id]: {
      ...(prev[asset.id] ?? getInitialStudioSession()),
      stage: 'run', versionTrack: 'p03', agentPanelOpen: true,
    } }));
    handleUpdateAsset(asset.id, { status: 'running', statusLabel: '示例流程运行中', candidateReady: false });
    if (!stayInWorkbench) {
      setCurrentScreen('s09');
    }
  };

  const handleCancelRun = () => {
    setActiveRun((prev) => ({ ...prev, status: 'cancelled' }));
  };

  const handleCompleteRunNow = () => {
    const owner = assets.find((asset) => asset.id === activeRun.assetId);
    const completed = owner && completeDemoRun(owner, activeRun);
    if (!completed) { setNotice('输入或方案已经变化，或者任务已取消，不能发布候选。'); return; }
    setActiveRun((prev) => ({
      ...prev,
      status: 'completed',
      stages: prev.stages.map((s) => ({
        ...s,
        status: 'completed',
        elapsed:
          s.step === 2 ? '00:44' : s.step === 3 ? '00:05' : s.step === 4 ? '00:03' : s.elapsed,
      })),
    }));
    setAssets((prev) => prev.map((asset) => asset.id === completed.id ? completed : asset));
    setStudioSessions((prev) => ({ ...prev, [completed.id]: {
      ...(prev[completed.id] ?? getInitialStudioSession()),
      stage: 'review', versionTrack: 'v03', agentPanelOpen: true,
    } }));
  };

  const handleConfirmArchive = () => {
    if (!canAdopt(selectedAsset)) { setNotice('候选、输入和方案不匹配，或该结果已驳回/归档，无法采用。'); return; }
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(
      2,
      '0'
    )}:${String(now.getMinutes()).padStart(2, '0')}`;

    const newArchive: ArchiveRecord = {
      id: `ARC-DEMO-${crypto.randomUUID().slice(0, 8)}`,
      assetId: selectedAsset.id,
      assetTitle: selectedAsset.displayTitle,
      adoptedVersion: selectedAsset.candidateVersion,
      reportId: selectedAsset.reportId,
      reviewer: '张评审',
      decisionDate: dateStr,
      notes:
        selectedAsset.reviewerComment || '已确认采用候选修复版本，保留原始只读输入快照。',
      fileSize: '示例决定记录 · 无模型文件包',
    };

    setArchives((prev) => [newArchive, ...prev]);
    handleUpdateAsset(selectedAsset.id, {
      status: 'archived',
      statusLabel: '已归档',
      actionLabel: '查看归档',
      isArchived: true,
      archivedAt: dateStr,
    });
    setArchiveConfirmOpen(false);
    setCurrentScreen('s13');
  };

  const handleRejectCandidate = (assetId: string, comment: string) => {
    handleUpdateAsset(assetId, {
      status: 'rejected',
      statusLabel: '形状判定已驳回',
      actionLabel: '查看记录',
      targetScreen: 's10',
      reviewerComment: comment || '形状合理性未通过人工评审，已驳回候选版本。',
    });
  };

  const isImportWizard =
    currentScreen === 's05-1' ||
    currentScreen === 's05-2' ||
    currentScreen === 's05-3' ||
    currentScreen === 's05-4';

  const navCompact = compactHeight || narrowWidth;

  return (
    <MotionConfig reducedMotion="user">
      <div className="h-[100dvh] w-full overflow-hidden flex flex-col bg-[#141617] text-[#F0EEE9]">
        {notice && <div role="alert" className="fixed z-[100] bottom-6 left-1/2 -translate-x-1/2 w-[min(90vw,560px)] p-md rounded-md border border-primary/40 bg-surface-raised text-body shadow-xl flex gap-md items-center">
          <span className="flex-1">{notice}</span><button aria-label="关闭提示" onClick={() => setNotice('')}>×</button>
        </div>}
        {/* Persistent Top Capsule Navigation — NEVER unmounts on route switch so shared slider glides smoothly */}
        <TopNavBar
          currentScreen={currentScreen}
          currentProject={currentProject}
          onSelectProject={handleSelectProject}
          onNavigate={setCurrentScreen}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          onOpenHelp={() => setHelpOpen(true)}
          compact={navCompact}
          userBadge={
            currentScreen === 's10'
              ? { initial: '张', name: '张评审', role: '评审员' }
              : { initial: '林', name: '林工', role: '操作员' }
          }
        />

        {/* Subtle Content-Only Crossfade (Top bar stays anchored, state & camera preserved) */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={isImportWizard ? 's05-wizard' : currentScreen}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="flex-1 min-h-0 flex flex-col overflow-hidden"
            >
              {currentScreen === 's04' && (
                <AssetLibraryPage
                  assets={assets}
                  filters={assetsFilters}
                  onUpdateFilters={handleUpdateAssetsFilters}
                  onNavigate={setCurrentScreen}
                  onSelectAssetAndNavigate={handleSelectAssetAndNavigate}
                />
              )}

              {isImportWizard && (
                <ImportWizardPage
                  step={currentScreen}
                  wizard={wizard}
                  onUpdateWizard={handleUpdateWizard}
                  onNavigate={setCurrentScreen}
                  onCreateAsset={handleCreateAsset}
                />
              )}

              {currentScreen === 's07' && (
                <AnalysisPage
                  asset={selectedAsset}
                  onNavigate={setCurrentScreen}
                  onUpdateAsset={handleUpdateAsset}
                  sharedCameraPose={sharedCameraPose}
                  onSharedCameraChange={setSharedCameraPose}
                />
              )}

              {currentScreen === 's08' && (
                <StudioPage
                  asset={selectedAsset}
                  assets={assets}
                  run={sessionRun}
                  session={studioSession}
                  compactHeight={compactHeight}
                  narrowWidth={narrowWidth}
                  onUpdateSession={handleUpdateStudioSession}
                  onSelectAsset={(assetId) => handleSelectAssetAndNavigate(assetId, 's08')}
                  onSelectProject={handleSelectProject}
                  onNavigate={setCurrentScreen}
                  onUpdateAsset={handleUpdateAsset}
                  onStartRun={handleStartRun}
                  onCancelRun={handleCancelRun}
                  onCompleteRunNow={handleCompleteRunNow}
                  onOpenReport={() => setReportOpen(true)}
                  onOpenArchiveConfirm={() => setArchiveConfirmOpen(true)}
                  onRejectCandidate={handleRejectCandidate}
                  sharedCameraPose={sharedCameraPose}
                  onSharedCameraChange={setSharedCameraPose}
                />
              )}

              {currentScreen === 's09' && runAsset && (
                <RunDetailPage
                  asset={runAsset}
                  run={activeRun}
                  onNavigate={setCurrentScreen}
                  onCancelRun={handleCancelRun}
                  onCompleteRunNow={handleCompleteRunNow}
                  sharedCameraPose={sharedCameraPose}
                  onSharedCameraChange={setSharedCameraPose}
                />
              )}

              {currentScreen === 's10' && (
                <ComparePage
                  asset={selectedAsset}
                  onNavigate={setCurrentScreen}
                  onUpdateAsset={handleUpdateAsset}
                  onOpenReport={() => setReportOpen(true)}
                  onOpenArchiveConfirm={() => setArchiveConfirmOpen(true)}
                  onRejectCandidate={handleRejectCandidate}
                  sharedCameraPose={sharedCameraPose}
                  onSharedCameraChange={setSharedCameraPose}
                />
              )}

              {(currentScreen === 's01' ||
                currentScreen === 's02' ||
                currentScreen === 's13' ||
                currentScreen === 's14' ||
                currentScreen === 's15' ||
                currentScreen === 's17') && (
                <WorkspacePages
                  screen={currentScreen}
                  assets={assets}
                  archives={archives}
                  activeRun={activeRun}
                  onNavigate={setCurrentScreen}
                  onSelectAssetAndNavigate={handleSelectAssetAndNavigate}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {reportOpen && (
          <ReportModal asset={selectedAsset} onClose={() => setReportOpen(false)} />
        )}

        {archiveConfirmOpen && (
          <ArchiveConfirmModal
            asset={selectedAsset}
            onClose={() => setArchiveConfirmOpen(false)}
            onConfirmArchive={handleConfirmArchive}
          />
        )}

        {commandPaletteOpen && (
          <CommandPaletteModal
            assets={assets}
            onClose={() => setCommandPaletteOpen(false)}
            onNavigate={setCurrentScreen}
            onSelectAssetAndNavigate={handleSelectAssetAndNavigate}
          />
        )}

        {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
      </div>
    </MotionConfig>
  );
}

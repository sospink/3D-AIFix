/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import {
  ArchiveConfirmModal,
  CommandPaletteModal,
  HelpModal,
  ReportModal,
} from './components/StudioModals';
import {
  IMAGE_URLS,
  INITIAL_ARCHIVES,
  INITIAL_ASSETS,
  INITIAL_IMPORT_STATE,
  INITIAL_RUN,
} from './data/mockData';
import { ManagementScreens } from './screens/ManagementScreens';
import { S04Assets } from './screens/S04Assets';
import { S05ImportWizard } from './screens/S05ImportWizard';
import { S07Analysis } from './screens/S07Analysis';
import { S08Studio } from './screens/S08Studio';
import { S09RunDetail } from './screens/S09RunDetail';
import { S10Compare } from './screens/S10Compare';
import { CameraPose, DEFAULT_STUDIO_CAMERA } from './three/viewportMath';
import {
  ArchiveRecord,
  Asset,
  ImportWizardState,
  RepairRun,
  ScreenId,
} from './types';

function getInitialScreen(): ScreenId {
  if (typeof window === 'undefined') return 's08';
  const param = new URLSearchParams(window.location.search).get('screen');
  const valid: ScreenId[] = [
    's01',
    's02',
    's04',
    's05-1',
    's05-2',
    's05-3',
    's05-4',
    's07',
    's08',
    's09',
    's10',
    's13',
    's14',
    's15',
    's17',
  ];
  if (param && valid.includes(param as ScreenId)) {
    return param as ScreenId;
  }
  return 's08';
}

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<ScreenId>(getInitialScreen);
  const [assets, setAssets] = useState<Asset[]>(INITIAL_ASSETS);
  const [selectedAssetId, setSelectedAssetId] = useState<string>('HOLDER-002');
  const [wizard, setWizard] = useState<ImportWizardState>(INITIAL_IMPORT_STATE);
  const [activeRun, setActiveRun] = useState<RepairRun>(INITIAL_RUN);
  const [archives, setArchives] = useState<ArchiveRecord[]>(INITIAL_ARCHIVES);
  const [sharedCameraPose, setSharedCameraPose] = useState<CameraPose>(DEFAULT_STUDIO_CAMERA);

  const [reportOpen, setReportOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const selectedAsset =
    assets.find((a) => a.id === selectedAssetId) ?? assets[0];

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

  // Tick elapsed seconds while on S09 and run is active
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

  const handleSelectAssetAndNavigate = (assetId: string, screen: ScreenId) => {
    setSelectedAssetId(assetId);
    setCurrentScreen(screen);
  };

  const handleUpdateAsset = (assetId: string, patch: Partial<Asset>) => {
    setAssets((prev) =>
      prev.map((a) => (a.id === assetId ? { ...a, ...patch } : a))
    );
  };

  const handleUpdateWizard = (patch: Partial<ImportWizardState>) => {
    setWizard((prev) => ({ ...prev, ...patch }));
  };

  const handleCreateAsset = (goToAnalysis: boolean) => {
    const rawName = wizard.assetName.trim() || '新导入模型 · NEW-005';
    const parts = rawName.split('·').map((s) => s.trim());
    const name = parts[0] || rawName;
    const id = parts[1] || `SCAN-${String(assets.length + 1).padStart(3, '0')}`;

    const existing = assets.find((a) => a.id === id);
    if (existing) {
      setSelectedAssetId(existing.id);
      setCurrentScreen(goToAnalysis ? 's07' : 's04');
      return;
    }

    const unitScale = wizard.unit === 'mm' ? 1 : wizard.unit === 'cm' ? 10 : 1000;
    const xMm = 56 * unitScale;
    const yMm = (wizard.upAxis === 'Y-Up' ? 80 : 56) * unitScale;
    const zMm = (wizard.upAxis === 'Y-Up' ? 56 : 80) * unitScale;

    const newAsset: Asset = {
      ...INITIAL_ASSETS[0],
      id,
      name,
      displayTitle: `${name} · ${id}`,
      project: wizard.project,
      sourceType: wizard.sourceType,
      device: wizard.device || '未知设备',
      operator: wizard.operator || '林工',
      version: 'v01',
      candidateVersion: 'v02',
      dimensionsSummary: `${xMm} × ${yMm} mm · 待分析`,
      bbox: { x: xMm, y: yMm, z: zMm },
      status: 'boundary_pending',
      statusLabel: '边界待确认',
      actionLabel: '模型分析',
      targetScreen: 's07',
      damagedImageUrl: IMAGE_URLS.penHolderDamaged,
      repairedImageUrl: IMAGE_URLS.penHolderRepaired,
    };

    setAssets((prev) => [newAsset, ...prev]);
    setSelectedAssetId(newAsset.id);
    setCurrentScreen(goToAnalysis ? 's07' : 's04');
  };

  const handleStartRun = (asset: Asset, stayInWorkbench = false) => {
    setActiveRun({
      id: 'run-r08',
      assetId: asset.id,
      assetTitle: asset.displayTitle,
      planId: `plan-${asset.planId}`,
      inputVersion: asset.version,
      candidateFile: `candidate-${asset.candidateVersion}.glb`,
      executionLocation: '本地 CPU 几何',
      elapsedSeconds: 42,
      status: 'running',
      stages: INITIAL_RUN.stages.map((s) => ({ ...s })),
    });
    if (!stayInWorkbench) {
      setCurrentScreen('s09');
    }
  };

  const handleCancelRun = () => {
    setActiveRun((prev) => ({ ...prev, status: 'cancelled' }));
  };

  const handleCompleteRunNow = () => {
    setActiveRun((prev) => ({
      ...prev,
      status: 'completed',
      stages: prev.stages.map((s) => ({
        ...s,
        status: 'completed',
        elapsed: s.step === 2 ? '00:44' : s.step === 3 ? '00:05' : s.step === 4 ? '00:03' : s.elapsed,
      })),
    }));
    handleUpdateAsset(activeRun.assetId, {
      status: 'review_pending',
      statusLabel: '检查通过 · 待评审',
      actionLabel: '对比评审',
      targetScreen: 's10',
    });
  };

  const handleConfirmArchive = () => {
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(now.getDate()).padStart(2, '0')} ${String(
      now.getHours()
    ).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    const newArchive: ArchiveRecord = {
      id: `ARC-2026-0${archives.length + 15}`,
      assetId: selectedAsset.id,
      assetTitle: selectedAsset.displayTitle,
      adoptedVersion: selectedAsset.candidateVersion,
      reportId: selectedAsset.reportId,
      reviewer: '张评审',
      decisionDate: dateStr,
      notes:
        selectedAsset.reviewerComment ||
        '已确认采用候选修复版本，保留原始只读输入快照。',
      fileSize: '15.4 MB',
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

  return (
    <>
      {currentScreen === 's04' && (
        <S04Assets
          assets={assets}
          onNavigate={setCurrentScreen}
          onSelectAssetAndNavigate={handleSelectAssetAndNavigate}
        />
      )}

      {(currentScreen === 's05-1' ||
        currentScreen === 's05-2' ||
        currentScreen === 's05-3' ||
        currentScreen === 's05-4') && (
        <S05ImportWizard
          step={currentScreen}
          wizard={wizard}
          onUpdateWizard={handleUpdateWizard}
          onNavigate={setCurrentScreen}
          onCreateAsset={handleCreateAsset}
        />
      )}

      {currentScreen === 's07' && (
        <S07Analysis
          asset={selectedAsset}
          onNavigate={setCurrentScreen}
          onUpdateAsset={handleUpdateAsset}
          onOpenHelp={() => setHelpOpen(true)}
          sharedCameraPose={sharedCameraPose}
          onSharedCameraChange={setSharedCameraPose}
        />
      )}

      {currentScreen === 's08' && (
        <S08Studio
          asset={selectedAsset}
          assets={assets}
          run={activeRun}
          onSelectAsset={(assetId) => setSelectedAssetId(assetId)}
          onNavigate={setCurrentScreen}
          onUpdateAsset={handleUpdateAsset}
          onStartRun={handleStartRun}
          onCancelRun={handleCancelRun}
          onCompleteRunNow={handleCompleteRunNow}
          onOpenReport={() => setReportOpen(true)}
          onOpenArchiveConfirm={() => setArchiveConfirmOpen(true)}
          onRejectCandidate={handleRejectCandidate}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          onOpenHelp={() => setHelpOpen(true)}
          sharedCameraPose={sharedCameraPose}
          onSharedCameraChange={setSharedCameraPose}
        />
      )}

      {currentScreen === 's09' && (
        <S09RunDetail
          asset={selectedAsset}
          run={activeRun}
          onNavigate={setCurrentScreen}
          onCancelRun={handleCancelRun}
          onCompleteRunNow={handleCompleteRunNow}
          onOpenHelp={() => setHelpOpen(true)}
          sharedCameraPose={sharedCameraPose}
          onSharedCameraChange={setSharedCameraPose}
        />
      )}

      {currentScreen === 's10' && (
        <S10Compare
          asset={selectedAsset}
          onNavigate={setCurrentScreen}
          onUpdateAsset={handleUpdateAsset}
          onOpenReport={() => setReportOpen(true)}
          onOpenArchiveConfirm={() => setArchiveConfirmOpen(true)}
          onRejectCandidate={handleRejectCandidate}
          onOpenHelp={() => setHelpOpen(true)}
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
        <ManagementScreens
          screen={currentScreen}
          assets={assets}
          archives={archives}
          activeRun={activeRun}
          onNavigate={setCurrentScreen}
          onSelectAssetAndNavigate={handleSelectAssetAndNavigate}
        />
      )}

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
    </>
  );
}

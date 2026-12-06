import React, { useState } from 'react';
import { AppIcon } from '../../components/AppIcon';
import { OrientationGizmo } from '../../components/OrientationGizmo';
import { SpatialViewport3D } from '../../components/SpatialViewport3D';
import { CameraPose } from '../../three/viewportMath';
import { Asset, RepairRun, ScreenId } from '../../types';

interface RunDetailPageProps {
  asset: Pick<Asset, 'id' | 'displayTitle' | 'sourceType' | 'candidateVersion' | 'regionId'>;
  run: RepairRun;
  onNavigate: (screen: ScreenId) => void;
  onCancelRun: () => void;
  onCompleteRunNow: () => void;
  sharedCameraPose: CameraPose | null;
  onSharedCameraChange: (pose: CameraPose) => void;
  connection?: {
    statusLabel: string;
    viewport: React.ReactNode | ((controls: { resetSignal: number; onQuaternionChange: (quaternion: [number, number, number, number]) => void }) => React.ReactNode);
    result?: React.ReactNode; onBack?: () => void;
    canCancel: boolean; sourceVersionLabel?: string; resultTitle?: string;
    reviewLabel?: string;
    hasCandidate?: boolean; candidateStatusLabel?: string;
    templateLabel?: string;
  };
}

const formatElapsed = (totalSeconds: number) => {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

export const RunDetailPage: React.FC<RunDetailPageProps> = ({
  asset,
  run,
  onNavigate,
  onCancelRun,
  onCompleteRunNow,
  sharedCameraPose,
  onSharedCameraChange,
  connection,
}) => {
  const [resetSignal, setResetSignal] = useState(0);
  const [gizmoQuat, setGizmoQuat] = useState<[number, number, number, number]>([0, 0, 0, 1]);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const stage2Elapsed = Math.max(0, run.elapsedSeconds - 4);

  return (
    <div className="flex-1 min-h-0 overflow-hidden flex flex-col bg-background">
      <div className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
        <header className="h-[52px] shrink-0 bg-surface border-b border-border-subtle px-lg flex items-center justify-between gap-md">
          <div className="flex items-center gap-sm min-w-0">
            {connection?.onBack && <button className="w-[28px] h-[30px] shrink-0 rounded-sm hover:bg-surface-hover inline-flex items-center justify-center text-text-muted" aria-label="返回任务列表" onClick={connection.onBack}><AppIcon name="arrow_back" size={16} /></button>}
            <span className="font-label text-label text-text-muted whitespace-nowrap">RE:FORM</span>
            <span className="text-border-control">/</span>
            <h1 className="font-heading text-workspace-title text-text-primary truncate">
              {asset.displayTitle}
            </h1>
            <span className="font-caption text-caption text-info whitespace-nowrap shrink-0">
              · {asset.sourceType}
            </span>
            {run.status === 'running' && (
              <span className="inline-flex items-center gap-xs px-sm py-xs rounded-sm bg-primary-container border border-primary/50 text-primary font-caption text-caption whitespace-nowrap shrink-0">
                <AppIcon name="sync" size={13} className="animate-spin" />
                <span>{connection?.statusLabel ?? '运行中'} · {run.id.slice(0, 12)}</span>
              </span>
            )}
            {run.status === 'completed' && (
              <span className="inline-flex items-center gap-xs px-sm py-xs rounded-sm bg-surface-raised border border-success/60 text-success font-caption text-caption whitespace-nowrap shrink-0">
                <AppIcon name="check_circle" size={13} />
                <span>{connection?.statusLabel ?? '已完成 · 候选已就绪'}</span>
              </span>
            )}
            {run.status === 'cancelled' && (
              <span className="inline-flex items-center gap-xs px-sm py-xs rounded-sm bg-surface-raised border border-error/60 text-error font-caption text-caption whitespace-nowrap shrink-0">
                <AppIcon name="cancel" size={13} />
                <span>{connection?.statusLabel ?? '已取消'}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-sm shrink-0">
            <div className="inline-flex items-center p-xs bg-background rounded-sm border border-border-subtle gap-xs">
              <button
                type="button"
                onClick={() => onNavigate('s08')}
                className="px-sm py-xs rounded-xs text-text-muted hover:text-text-primary font-label text-label transition-colors duration-state-change whitespace-nowrap"
              >
                方案工作台
              </button>
              <span className="px-sm py-xs rounded-xs bg-surface-raised text-text-primary font-label text-label whitespace-nowrap">
                执行详情
              </span>
              <button
                type="button"
                onClick={() => onNavigate('s10')}
                className="px-sm py-xs rounded-xs text-text-muted hover:text-text-primary font-label text-label transition-colors duration-state-change whitespace-nowrap"
              >
                {connection && !connection.hasCandidate ? '资产工作台' : '候选评审'}
              </button>
            </div>
          </div>
        </header>

        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-auto lg:overflow-hidden">
          <div className="flex-1 min-w-0 flex flex-col min-h-[320px] lg:min-h-0 overflow-hidden">
            {/* Continuous 3D Canvas */}
            <main className="flex-1 min-h-0 bg-[#15181A] relative overflow-hidden">
              {(typeof connection?.viewport === 'function' ? connection.viewport({ resetSignal, onQuaternionChange: setGizmoQuat }) : connection?.viewport) ?? <SpatialViewport3D
                assetId={asset.id}
                showPatch={run.status === 'completed'}
                showBoundary={run.status !== 'completed'}
                patchOpacity={0.82}
                patchOnly={false}
                wireframe={false}
                measureMode={false}
                selectedRegion="R-01"
                interactionMode="orbit"
                resetSignal={resetSignal}
                externalCameraPose={sharedCameraPose}
                viewportId="run-main"
                onCameraPoseChange={(pose) => onSharedCameraChange(pose)}
                onQuaternionChange={setGizmoQuat}
                testId="run-3d-viewport"
              />}

              <div className="absolute top-lg left-lg z-10 bg-[#1C1F21]/90 border border-border-subtle rounded-sm px-md py-xs flex items-center gap-md pointer-events-none">
                <span className="font-caption text-caption text-text-primary">
                  {connection?.resultTitle ?? (run.status === 'completed'
                    ? `候选产物 ${run.candidateFile} 已生成`
                    : `当前显示输入版本 ${run.inputVersion}`)}
                </span>
                <span className="text-border-control">|</span>
                <span className="font-caption text-caption text-text-muted">
                  {connection ? connection.hasCandidate ? '可前往对比评审页面检查本次候选' : '状态以服务端记录为准，可返回资产工作台继续处理' : run.status === 'completed'
                    ? '可前往对比评审页面进行双视口检查'
                    : '候选产物就绪后刷新画布'}
                </span>
              </div>

              <div className="absolute top-lg right-lg z-10 bg-[#1C1F21]/90 border border-border-subtle rounded-sm px-md py-xs pointer-events-none">
                <span className="font-technical text-technical text-primary tabular-nums">
                  {connection ? '提交后历时' : '已用时'} {formatElapsed(run.elapsedSeconds)}
                </span>
              </div>

              <div className="absolute bottom-md left-lg z-10 pointer-events-none">
                <span className="font-technical text-caption text-info tabular-nums">
                  锁定输入快照: input-{run.inputVersion} · 区域 {asset.regionId}
                </span>
              </div>

              <div className="absolute bottom-md left-1/2 -translate-x-1/2 z-10 bg-[#1C1F21]/92 border border-border-subtle rounded-sm p-xs flex items-center gap-xs">
                <button
                  type="button"
                  onClick={() => setResetSignal((n) => n + 1)}
                  className="h-[32px] px-sm rounded-xs hover:bg-surface-hover text-text-secondary hover:text-text-primary inline-flex items-center gap-xs font-label text-caption"
                >
                  <AppIcon name="center_focus_strong" size={15} />
                  <span>复位视角</span>
                </button>
              </div>

              <div className="absolute bottom-md right-lg z-10">
                <OrientationGizmo
                  quaternion={gizmoQuat}
                  onSnapPreset={() => setResetSignal((n) => n + 1)}
                />
              </div>
            </main>

            {/* Bottom Version Rail */}
            <div className="h-[54px] shrink-0 bg-surface border-t border-border-subtle px-lg flex items-center justify-between gap-lg">
              <div className="flex items-center gap-sm">
                <span className="font-caption text-caption text-text-muted">版本轨道</span>
                <div className="flex items-center gap-xs">
                  <div className="px-sm py-xs rounded-xs bg-background border border-border-subtle font-technical text-caption text-text-muted">
                    {connection?.sourceVersionLabel ?? '原始扫描 v01'}
                  </div>
                  <span className="text-text-muted text-caption">→</span>
                  <div className="px-sm py-xs rounded-xs bg-primary-container border border-primary font-technical text-caption text-primary">
                    工作版本 {run.inputVersion}
                  </div>
                  <span className="text-text-muted text-caption">→</span>
                  {connection && !connection.hasCandidate ? <span className="px-sm py-xs rounded-xs bg-background border border-border-subtle font-technical text-caption text-text-muted">{connection.candidateStatusLabel ?? '本任务没有已发布候选'}</span> : <button
                    type="button"
                    onClick={() => onNavigate('s10')}
                    className="px-sm py-xs rounded-xs bg-background border border-dashed border-primary/60 font-technical text-caption text-warning"
                  >
                    候选 {asset.candidateVersion} ·{' '}
                    {run.status === 'completed'
                      ? '已就绪'
                      : run.status === 'cancelled'
                      ? '已中止'
                      : '生成中...'}
                  </button>}
                </div>
              </div>
              <span className="font-caption text-caption text-text-muted hidden md:inline">
                离开页面不取消后台任务
              </span>
            </div>
          </div>

          {/* Independent 348px Right Run Timeline Inspector */}
          <aside className="w-full lg:w-[348px] shrink-0 bg-surface border-l border-border-subtle flex flex-col min-h-0">
            <div className="px-lg pt-sm border-b border-border-subtle shrink-0">
              <div role="tablist" aria-label="Agent 检查器" className="flex items-center gap-lg">
                <button
                  type="button"
                  role="tab"
                  aria-selected="false"
                  onClick={() => onNavigate('s08')}
                  className="h-[38px] border-b-2 border-transparent text-text-muted hover:text-text-secondary font-label text-label inline-flex items-center"
                >
                  <span>方案</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected="true"
                  className="h-[38px] border-b-2 border-primary text-text-primary font-label text-label"
                >
                  <span>执行</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected="false"
                  onClick={() => onNavigate('s10')}
                  className="h-[38px] border-b-2 border-transparent text-text-muted hover:text-text-secondary font-label text-label inline-flex items-center"
                >
                  <span>{connection && !connection.hasCandidate ? '结果' : '检查'}</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-md flex flex-col gap-md">
              <div className="p-md rounded-sm bg-background border border-border-subtle grid grid-cols-2 gap-sm">
                <div>
                  <div className="font-caption text-caption text-text-muted">任务编号</div>
                  <div className="font-technical text-technical text-text-primary break-all">{run.id}</div>
                </div>
                <div>
                  <div className="font-caption text-caption text-text-muted">绑定方案</div>
                  <div className="font-technical text-technical text-text-primary">
                    {run.planId} · {run.inputVersion}
                  </div>
                  {connection?.templateLabel && <p className="font-caption text-[11px] text-text-muted mt-1">{connection.templateLabel}</p>}
                </div>
                <div>
                  <div className="font-caption text-caption text-text-muted">执行位置</div>
                  <div className="font-caption text-caption text-text-primary">
                    {run.executionLocation}
                  </div>
                </div>
                <div>
                  <div className="font-caption text-caption text-text-muted">{connection ? '提交后历时' : '已用时间'}</div>
                  <div className="font-technical text-technical text-primary tabular-nums">
                    {formatElapsed(run.elapsedSeconds)}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-sm">
                <div className="flex items-center justify-between">
                  <span className="font-label text-label text-text-secondary">结构化执行事件</span>
                  {run.status === 'running' && run.isDemo !== false && (
                    <button
                      type="button"
                      onClick={onCompleteRunNow}
                      className="font-caption text-caption text-primary hover:underline"
                    >
                      模拟完成阶段
                    </button>
                  )}
                </div>

                {run.stages.map((stage) => {
                  const isDone = stage.status === 'completed';
                  const isRunning = stage.status === 'running';
                  return (
                    <div
                      key={stage.step}
                      className={`p-sm rounded-sm flex flex-col gap-xs ${
                        isRunning
                          ? 'bg-surface-raised border border-primary'
                          : 'bg-background border border-border-subtle'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div
                          className={`flex items-center gap-xs ${
                            isDone
                              ? 'text-success'
                              : isRunning
                              ? 'text-primary'
                              : 'text-text-muted'
                          }`}
                        >
                          <AppIcon
                            name={
                              isDone
                                ? 'check_circle'
                                : isRunning
                                ? 'autorenew'
                                : stage.step === 3
                                ? 'hourglass_empty'
                                : 'fact_check'
                            }
                            size={15}
                            className={isRunning ? 'animate-spin' : ''}
                          />
                          <span className="font-label text-caption">{stage.title}</span>
                        </div>
                        <span
                          className={`font-technical text-caption tabular-nums ${
                            isRunning ? 'text-primary' : 'text-text-muted'
                          }`}
                        >
                          {isRunning && !connection ? formatElapsed(stage2Elapsed) : stage.elapsed}
                        </span>
                      </div>
                      <p
                        className={`font-caption text-caption ${
                          isRunning
                            ? 'text-text-primary'
                            : isDone
                            ? 'text-text-secondary'
                            : 'text-text-muted'
                        }`}
                      >
                        {stage.detail}
                      </p>
                      {stage.note && isRunning && (
                        <span className="font-caption text-[11px] text-text-muted">
                          {stage.note}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
              {connection?.result}

              <div className="p-sm rounded-sm bg-background border border-border-subtle flex items-start gap-sm">
                <AppIcon name="info" size={16} className="text-info mt-[1px]" />
                <p className="font-caption text-caption text-text-secondary">
                  {connection ? '此处展示服务端保存的任务与输入版本；执行完成不等于人员采用，原始文件保持只读。' : '任务完成后将生成候选版本并等待评审，系统不会自动采用或覆盖原始输入。'}
                </p>
              </div>
            </div>

            <div className="p-md border-t border-border-subtle bg-surface flex items-center gap-sm shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('s10')}
                className="flex-1 h-[38px] px-md bg-surface-raised hover:bg-surface-hover text-text-primary border border-border-subtle rounded-sm font-label text-label inline-flex items-center justify-center transition-colors duration-state-change"
              >
                <span>
                  {connection?.reviewLabel ?? (run.status === 'completed' ? '进入 候选评审' : '查看已就绪候选')}
                </span>
              </button>
              {run.status === 'running' && (!connection || connection.canCancel) && !confirmCancel && (
                <button
                  type="button"
                  onClick={() => setConfirmCancel(true)}
                  className="h-[38px] px-md bg-surface-raised hover:bg-surface-hover text-error border border-border-control rounded-sm font-label text-label inline-flex items-center justify-center transition-colors duration-state-change"
                >
                  <span>请求取消</span>
                </button>
              )}
              {run.status === 'running' && (!connection || connection.canCancel) && confirmCancel && (
                <button
                  type="button"
                  onClick={() => {
                    onCancelRun();
                    setConfirmCancel(false);
                  }}
                  className="h-[38px] px-md bg-error/20 hover:bg-error/30 text-error border border-error rounded-sm font-label text-label inline-flex items-center justify-center transition-colors duration-state-change"
                >
                  <span>确认取消</span>
                </button>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};

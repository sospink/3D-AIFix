import React, { useState } from 'react';
import { AppIcon } from '../../components/AppIcon';
import { StudioSelect } from '../../components/StudioSelect';
import { StudioAssetArtwork } from '../../components/StudioAssetArtwork';
import { ArchiveRecord, RepairRun, ScreenId } from '../../types';
import type { AssetLibraryEntry } from '../assets/AssetLibraryPage';

function shellArgument(value: string) { return "'" + value.replace(/'/g, "'\\''") + "'"; }

export interface WorkspaceTaskEntry {
  id: string; assetId?: string; assetTitle: string; planId: string; inputVersion: string;
  executionLocation: string; status: string;
  targetScreen?: ScreenId; actionLabel?: string;
}
export interface WorkspaceProjectEntry {
  id: string; name: string; description: string; lead: string; updatedAt: string;
  assetCount?: number; pendingReview?: number; archivedCount?: number;
}
export interface WorkspaceConnection {
  capture?: { projectId: string; username: string; endpoint: string };
  canImport?: boolean; assetTotal?: number; archiveTotal?: number; feedback?: React.ReactNode;
  footer?: React.ReactNode; toolbar?: React.ReactNode;
  renderArtwork?: (asset: AssetLibraryEntry) => React.ReactNode;
  tasks?: WorkspaceTaskEntry[]; onTask?: (task: WorkspaceTaskEntry) => void;
  renderTaskActions?: (task: WorkspaceTaskEntry) => React.ReactNode;
  renderArchiveActions?: (archive: ArchiveRecord) => React.ReactNode;
  renderArchiveStatus?: (archive: ArchiveRecord) => React.ReactNode;
  projects?: WorkspaceProjectEntry[]; projectActions?: (project: WorkspaceProjectEntry) => React.ReactNode;
  headerActions?: React.ReactNode; onRefresh?: () => void;
  resources?: {
    geometryWorker: string; formats: string[]; maxUploadBytes: number; storage: string;
    harnessEnabled: boolean; gpuConfigured: boolean;
    activePlannerProvider?: string; activePlannerModel?: string;
    providers: Record<string, { configured: boolean; model: string }>;
  };
}

interface WorkspacePagesProps {
  screen: 's01' | 's02' | 's13' | 's14' | 's15' | 's17';
  assets?: AssetLibraryEntry[];
  archives?: ArchiveRecord[];
  activeRun?: RepairRun;
  onNavigate: (screen: ScreenId) => void;
  onSelectAssetAndNavigate: (assetId: string, screen: ScreenId) => void;
  connection?: WorkspaceConnection;
}

export const WorkspacePages: React.FC<WorkspacePagesProps> = ({
  screen,
  assets = [],
  archives = [],
  activeRun,
  onNavigate,
  onSelectAssetAndNavigate,
  connection,
}) => {
  const [localComputeThreads, setLocalComputeThreads] = useState('8 核 CPU');
  const [autoSaveInterval, setAutoSaveInterval] = useState('5 分钟');

  const pendingActionCount = assets.filter(
    (a) => a.status === 'plan_pending' || a.status === 'boundary_pending'
  ).length;
  const pendingReviewCount = assets.filter((a) => a.status === 'review_pending').length;
  const pendingAssets = assets.filter(asset => ['plan_pending', 'review_pending', 'boundary_pending'].includes(asset.status));
  const projects: WorkspaceProjectEntry[] = connection?.projects ?? [];
  const tasks: WorkspaceTaskEntry[] = connection ? connection.tasks ?? [] : (activeRun ? [
    activeRun,
    { id: 'run-r06', assetId: 'LID-001', assetTitle: '收纳盒盖 · LID-001', planId: 'plan-p02',
      inputVersion: 'v04', executionLocation: '本地 CPU 几何', status: 'completed',
      targetScreen: 's10', actionLabel: '进入评审' },
  ] : []);
  const recentTask = tasks.find(task => ['RUNNING', 'QUEUED', 'CANCEL_REQUESTED', 'running'].includes(task.status)) ?? tasks[0];
  const taskStatus = (status: string) => ({
    completed: '已完成 · 待评审', running: '运行中', cancelled: '已取消', COMPLETED: '执行完成',
    FAILED: '失败', CANCELLED: '已取消', RUNNING: '执行中', QUEUED: '排队中', CANCEL_REQUESTED: '取消中',
  }[status] ?? status);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#141617]">
      <div className="max-w-[1280px] mx-auto px-lg sm:px-xxl py-xl flex flex-col gap-xl">
        {connection?.feedback}
        {/* S01: Overview — Editorial Continue Working & Pending Actions (No KPI card wall) */}
        {screen === 's01' && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-md pb-lg border-b border-[#252A2E]">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-baseline gap-md">
                  <h1 className="font-title text-[24px] font-semibold text-[#F0EEE9]">工作概览</h1>
                  <div className="flex items-center gap-sm font-caption text-[12.5px] text-[#929CA5] tabular-nums">
                    <span>资产 {connection?.assetTotal ?? assets.length}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#EDB263]">{connection ? '最近待确认' : '待确认'} {pendingActionCount}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#85D4AE]">{connection ? '最近待评审' : '待评审'} {pendingReviewCount}</span>
                    <span aria-hidden="true">·</span>
                    <span>已归档 {connection?.archiveTotal ?? archives.length}</span>
                  </div>
                </div>
                <p className="font-body text-[13.5px] text-[#929CA5]">
                  继续处理进行中的模型资产，或跟进待确认方案与候选评审。
                </p>
              </div>
              <button
                type="button"
                disabled={connection?.canImport === false}
                onClick={() => onNavigate('s05-1')}
                className="h-[40px] px-lg rounded-[6px] btn-primary-craft font-label text-[13px] font-medium inline-flex items-center gap-xs"
              >
                <AppIcon name="upload_file" size={16} />
                <span>导入模型</span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-xl items-start">
              {/* Continue Working: Recent Model Assets */}
              <section className="lg:col-span-2 flex flex-col gap-md">
                <div className="flex items-center justify-between">
                  <h2 className="font-heading text-[16px] font-semibold text-[#F0EEE9]">
                    继续工作
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigate('s04')}
                    className="font-label text-[12.5px] text-[#EDB263] hover:underline"
                  >
                    全部资产库
                  </button>
                </div>
                <div className="kin-row-list rounded-[10px] bg-[#1A1D20] border border-[#262B30] divide-y divide-[#252A2F]">
                  {assets.map((asset) => (
                    <div
                      key={asset.id}
                      className="px-lg py-md flex items-center justify-between gap-md hover:bg-[#22262A]/60 transition-colors"
                    >
                      <div className="flex items-center gap-md min-w-0">
                        <div className="w-[46px] h-[36px] rounded-[6px] bg-[#141617] border border-[#2B3136] flex items-center justify-center shrink-0 overflow-hidden">
                          {connection?.renderArtwork?.(asset) ?? <StudioAssetArtwork assetId={asset.id} variant="damaged" className="w-[42px] h-[32px]" />}
                        </div>
                        <div className="flex flex-col min-w-0">
                          <div className="flex items-center gap-sm">
                            <span className="font-label text-[13.5px] text-[#F0EEE9] truncate">
                              {asset.displayTitle}
                            </span>
                            <span className="font-technical text-[11px] text-[#929CA5]">
                              {asset.version}
                            </span>
                            <span className="font-caption text-[11px] text-[#8BC7E8]">
                              {asset.sourceType}
                            </span>
                          </div>
                          <span className="font-caption text-[12px] text-[#929CA5] truncate">
                            {asset.project} · {asset.dimensionsSummary}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-md shrink-0">
                        <span className="hidden sm:inline font-caption text-[12px] text-[#BBC0C5]">
                          {asset.statusLabel}
                        </span>
                        <button
                          type="button"
                          onClick={() => onSelectAssetAndNavigate(asset.id, asset.targetScreen)}
                          className="h-[32px] px-sm rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] text-[#F0EEE9] font-label text-[12px]"
                        >
                          {asset.actionLabel}
                        </button>
                      </div>
                    </div>
                  ))}
                  {connection && assets.length === 0 && !connection.feedback && <div className="p-xl text-center font-body text-[13px] text-text-muted">当前项目还没有模型资产，从导入一个残缺模型开始。</div>}
                </div>
              </section>

              {/* Right Column: Pending Actions & Active Run */}
              <aside className="flex flex-col gap-lg">
                <section className="flex flex-col gap-sm">
                  <h2 className="font-heading text-[16px] font-semibold text-[#F0EEE9]">
                    待我处理
                  </h2>
                  <div className="kin-row-list rounded-[10px] bg-[#1A1D20] border border-[#262B30] divide-y divide-[#252A2F]">
                    {connection ? pendingAssets.map(asset => <button
                      key={asset.id} type="button" onClick={() => onSelectAssetAndNavigate(asset.id, asset.targetScreen)}
                      className="w-full p-md text-left hover:bg-[#22262A]/60 transition-colors flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-sm"><span className={`font-label text-[13px] ${asset.status === 'review_pending' ? 'text-[#85D4AE]' : 'text-[#EDB263]'}`}>{asset.statusLabel}</span><span className="font-technical text-[11px] text-[#929CA5]">{asset.id.slice(0, 8)}</span></div>
                      <span className="font-caption text-[12px] text-[#929CA5]">{asset.displayTitle} · {asset.actionLabel}</span>
                    </button>) : <>
                    <button
                      type="button"
                      onClick={() => onSelectAssetAndNavigate('HOLDER-002', 's08')}
                      className="w-full p-md text-left hover:bg-[#22262A]/60 transition-colors flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-label text-[13px] text-[#EDB263]">
                          方案待确认 · p03
                        </span>
                        <span className="font-technical text-[11px] text-[#929CA5]">HOLDER-002</span>
                      </div>
                      <span className="font-caption text-[12px] text-[#929CA5]">
                        桌面笔筒侧壁圆柱拟合方案已就绪，确认假设后可执行。
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectAssetAndNavigate('LID-001', 's10')}
                      className="w-full p-md text-left hover:bg-[#22262A]/60 transition-colors flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-label text-[13px] text-[#85D4AE]">
                          候选待评审 · v05
                        </span>
                        <span className="font-technical text-[11px] text-[#929CA5]">LID-001</span>
                      </div>
                      <span className="font-caption text-[12px] text-[#929CA5]">
                        收纳盒盖拓扑边界已封闭，等待双视口对比评审。
                      </span>
                    </button>
                    </>}
                    {connection && !pendingAssets.length && <p className="p-md font-caption text-[12px] text-text-muted">最近资产没有待确认或待评审事项。</p>}
                  </div>
                </section>

                <section className="flex flex-col gap-sm">
                  <div className="flex items-center justify-between">
                    <h2 className="font-heading text-[16px] font-semibold text-[#F0EEE9]">
                      {connection ? '最近任务' : '运行中任务'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => onNavigate('s14')}
                      className="font-caption text-[12px] text-[#929CA5] hover:text-[#F0EEE9]"
                    >
                      全部任务
                    </button>
                  </div>
                  <div className="p-md rounded-[10px] bg-[#1A1D20] border border-[#262B30] flex flex-col gap-sm">
                    {recentTask ? <><div className="flex items-center justify-between gap-sm">
                      <span className="font-technical text-[12px] text-[#EDB263]">
                        {recentTask.id.slice(0, 12)}
                      </span>
                      <span className="font-caption text-[11.5px] text-[#BBC0C5]">
                        {recentTask.executionLocation}
                      </span>
                    </div>
                    <div className="font-label text-[13px] text-[#F0EEE9]">
                      {recentTask.assetTitle}
                    </div>
                    <button
                      type="button"
                      onClick={() => connection?.onTask ? connection.onTask(recentTask) : onNavigate('s09')}
                      className="h-[32px] px-sm rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] text-[#F0EEE9] font-label text-[12px] self-start"
                    >
                      {connection ? `${taskStatus(recentTask.status)} · 查看执行详情` : '查看执行事件流'}
                    </button>
                    </> : <p className="font-caption text-[12px] text-text-muted">尚无任务记录。导入、规划与修复后在此追踪。</p>}
                  </div>
                </section>
              </aside>
            </div>
          </>
        )}

        {/* S02: Projects */}
        {screen === 's02' && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-md pb-lg border-b border-[#252A2E]">
              <div className="flex items-baseline gap-md">
                <h1 className="font-title text-[24px] font-semibold text-[#F0EEE9]">项目列表</h1>
                <span className="font-caption text-[13px] text-[#929CA5]">
                  共 {projects.length} 个修复项目
                </span>
              </div>
              {connection?.headerActions ?? <button
                type="button"
                onClick={() => onNavigate('s04')}
                className="h-[36px] px-md rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] text-[#F0EEE9] font-label text-[13px]"
              >
                浏览全部资产
              </button>}
            </div>
            {connection?.toolbar}

            <div className="kin-row-list rounded-[10px] bg-[#1A1D20] border border-[#262B30] divide-y divide-[#252A2F]">
              {projects.map((proj) => (
                <article
                  key={proj.id}
                  className="p-lg flex flex-col md:flex-row md:items-center justify-between gap-lg hover:bg-[#22262A]/50 transition-colors"
                >
                  <div className="flex flex-col gap-1 max-w-2xl">
                    <div className="flex items-center gap-sm">
                      <span className="font-technical text-[11.5px] text-[#929CA5]" title={proj.id}>
                        {proj.id.length > 16 ? proj.id.slice(0, 8) : proj.id}
                      </span>
                      <h2 className="font-heading text-[16px] font-semibold text-[#F0EEE9]">
                        {proj.name}
                      </h2>
                      <span className="font-caption text-[12px] text-[#929CA5]">
                        负责人：{proj.lead}
                      </span>
                    </div>
                    <p className="font-body text-[13px] text-[#BBC0C5]">{proj.description}</p>
                    <span className="font-caption text-[11.5px] text-[#7E8892]">
                      {connection ? '项目时间' : '最近活动'}：{proj.updatedAt}
                    </span>
                  </div>
                  <div className="flex items-center gap-lg shrink-0">
                    <div className="flex items-center gap-md font-technical text-[12px] tabular-nums">
                      <span className="text-[#BBC0C5]">资产 {proj.assetCount ?? '—'}</span>
                      <span className="text-[#EDB263]">待评审 {proj.pendingReview ?? '—'}</span>
                      <span className="text-[#85D4AE]">归档 {proj.archivedCount ?? '—'}</span>
                    </div>
                    {connection?.projectActions?.(proj) ?? <button
                      type="button"
                      onClick={() => onNavigate('s04')}
                      className="h-[34px] px-md rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] text-[#F0EEE9] font-label text-[12.5px]"
                    >
                      查看项目资产
                    </button>}
                  </div>
                </article>
              ))}
            </div>
          </>
        )}

        {/* S14: Runs */}
        {screen === 's14' && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-md pb-lg border-b border-[#252A2E]">
              <div className="flex flex-col gap-1">
                <div className="flex items-baseline gap-md">
                  <h1 className="font-title text-[24px] font-semibold text-[#F0EEE9]">修复任务</h1>
                  <span className="font-caption text-[13px] text-[#929CA5]">
                    {connection ? '真实任务记录 · 执行完成、检查与人员采用独立保存' : '演示流程列表 · 未连接计算服务，流程完成与采用独立展示'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => connection?.onRefresh ? connection.onRefresh() : onNavigate('s09')}
                className="h-[38px] px-md rounded-[6px] btn-primary-craft font-label text-[13px] font-medium"
              >
                {connection ? '刷新任务记录' : `查看运行任务 ${activeRun?.id ?? ''}`}
              </button>
            </div>
            {connection?.toolbar}

            <div className="rounded-[10px] bg-[#1A1D20] border border-[#262B30] overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#262B30] font-caption text-[12px] text-[#929CA5]">
                    <th className="py-sm px-lg font-medium">任务编号</th>
                    <th className="py-sm px-md font-medium">目标资产</th>
                    <th className="py-sm px-md font-medium">绑定方案</th>
                    <th className="py-sm px-md font-medium">执行位置</th>
                    <th className="py-sm px-md font-medium">执行状态</th>
                    <th className="py-sm px-lg font-medium text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#252A2F] font-body text-[13px]">
                  {tasks.map(task => <tr key={task.id} className="h-[54px] hover:bg-[#22262A]/60 transition-colors">
                    <td className="py-sm px-lg font-technical text-[12px] text-[#EDB263]">
                      <span title={task.id}>{task.id.slice(0, 12)}</span>
                    </td>
                    <td className="py-sm px-md text-[#F0EEE9]">{task.assetTitle}</td>
                    <td className="py-sm px-md font-technical text-[12px] text-[#BBC0C5]">
                      {task.planId} · {task.inputVersion}
                    </td>
                    <td className="py-sm px-md text-[#BBC0C5]">{task.executionLocation}</td>
                    <td className="py-sm px-md">
                      <span
                        className={`font-caption text-[12px] ${
                          ['completed', 'COMPLETED'].includes(task.status)
                            ? 'text-[#85D4AE]'
                            : ['cancelled', 'CANCELLED', 'FAILED'].includes(task.status)
                            ? 'text-[#F28F85]'
                            : 'text-[#EDB263]'
                        }`}
                      >
                        {taskStatus(task.status)}
                      </span>
                    </td>
                    <td className="py-sm px-lg text-right">
                      {connection?.renderTaskActions?.(task) ?? <button
                        type="button"
                        onClick={() => connection?.onTask ? connection.onTask(task) : task.targetScreen && task.assetId ? onSelectAssetAndNavigate(task.assetId, task.targetScreen) : onNavigate('s09')}
                        className="h-[30px] px-sm rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] font-label text-[12px] text-[#F0EEE9]"
                      >
                        {task.actionLabel ?? '查看事件流'}
                      </button>}
                    </td>
                  </tr>)}
                  {connection && !tasks.length && <tr><td colSpan={6} className="p-xl text-center text-text-muted">当前条件下没有任务记录。</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* S13: Archives */}
        {screen === 's13' && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-md pb-lg border-b border-[#252A2E]">
              <div className="flex items-baseline gap-md">
                <h1 className="font-title text-[24px] font-semibold text-[#F0EEE9]">归档中心</h1>
                <span className="font-caption text-[13px] text-[#929CA5] tabular-nums">
                  共 {connection?.archiveTotal ?? archives.length} 份不可变归档快照
                </span>
              </div>
            </div>
            {connection?.toolbar}

            <div className="kin-row-list rounded-[10px] bg-[#1A1D20] border border-[#262B30] divide-y divide-[#252A2F]">
              {archives.map((arc) => (
                <div
                  key={arc.id}
                  className="p-lg flex flex-col gap-sm hover:bg-[#22262A]/40 transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-md">
                    <div className="flex flex-wrap items-center gap-sm min-w-0">
                      <span className="font-technical text-[12px] text-[#EDB263] break-all">{arc.id}</span>
                      <span className="font-heading text-[15px] font-semibold text-[#F0EEE9]">
                        {arc.assetTitle}
                      </span>
                      <span className="px-2 py-[2px] rounded-full bg-[#1C2A24] border border-[#85D4AE]/30 font-technical text-[11px] text-[#85D4AE]">
                        采用 {arc.adoptedVersion}
                      </span>
                      {connection?.renderArchiveStatus?.(arc)}
                    </div>
                    <span className="font-technical text-[12px] text-[#929CA5] tabular-nums">
                      {arc.decisionDate} · {arc.fileSize}
                    </span>
                  </div>
                  <p className="font-body text-[13px] text-[#BBC0C5]">{arc.notes}</p>
                  <div className="font-caption text-[12px] text-[#929CA5]">
                    采用人：{arc.reviewer} · 检查报告：{arc.reportId} · 原始输入只读留存
                  </div>
                  {connection?.renderArchiveActions?.(arc)}
                </div>
              ))}
              {connection && archives.length === 0 && <p className="p-xl text-center font-body text-[13px] text-text-muted">尚无符合条件的归档。候选经过人员采用后会保存在这里。</p>}
            </div>
          </>
        )}

        {/* S15: Sources & Acquisition */}
        {screen === 's15' && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-md pb-lg border-b border-[#252A2E]">
              <div className="flex flex-col gap-1">
                <h1 className="font-title text-[24px] font-semibold text-[#F0EEE9]">采集与接入</h1>
                <span className="font-caption text-[13px] text-[#929CA5]">
                  真实链路：MetroY Ultra → 原厂扫描软件 → 模型导出 → 平台接入
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('s05-1')}
                className="h-[38px] px-md rounded-[6px] btn-primary-craft font-label text-[13px] font-medium"
                disabled={connection?.canImport === false}
                title={connection?.canImport === false ? '当前项目角色没有导入权限' : undefined}
              >
                手动上传导入
              </button>
            </div>

            <div className="max-w-4xl flex flex-col gap-lg">
              <div className="p-lg rounded-[10px] bg-[#1A1D20] border border-[#262B30] flex flex-wrap items-start justify-between gap-md">
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-sm">
                    <h2 className="font-heading text-[16px] font-semibold text-[#F0EEE9]">
                      本机导出目录同步
                    </h2>
                    <span className="px-2 py-[2px] rounded-full bg-[#24282B] border border-[#33393E] font-caption text-[11px] text-[#929CA5]">
                      平台未直接连接扫描仪
                    </span>
                  </div>
                  <p className="font-body text-[13px] text-[#BBC0C5]">
                    可选本机工具 · 由你在采集电脑上启动
                  </p>
                  <p className="font-caption text-[12px] text-[#929CA5]">
                    导出 OBJ / STL / GLB / PLY 网格后，工具等待文件写入稳定，再按当前项目权限分块接入。支持中断续传，不会自动批准修复。
                  </p>
                </div>
                <details className="w-full pt-md border-t border-border-subtle text-caption text-text-secondary">
                  <summary className="cursor-pointer text-primary">如何在本机启用</summary>
                  <p className="mt-md">macOS / Linux，在项目源码目录准备好 Python 和 uv；下列命令只检查指定目录，不登录、不上传。</p>
                  <pre className="mt-sm p-md rounded-sm bg-background whitespace-pre-wrap break-all font-technical text-[11px]">uv run --project services/capture aifix-capture --dry-run --directory "/你的原厂导出目录"</pre>
                  {connection?.capture?.projectId ? <>
                    <p className="mt-md">确认文件与单位后，同步一轮。密码在本机终端掩码输入，不写进命令；请按实际导出约定核对 mm 与 Z-Up。</p>
                    <pre className="mt-sm p-md rounded-sm bg-background whitespace-pre-wrap break-all font-technical text-[11px]">{'uv run --project services/capture aifix-capture --once --directory "/你的原厂导出目录" --endpoint ' + shellArgument(connection.capture.endpoint) + ' --project ' + shellArgument(connection.capture.projectId) + ' --username ' + shellArgument(connection.capture.username) + ' --units mm --up-axis Z'}</pre>
                  </> : <p className="mt-md">请先选择项目，才可生成对应接入命令。</p>}
                  <p className="mt-md">Web 不读取你的本机目录，也不探测工具是否在线。持续检查需主动使用 --watch；停止终端即可停止同步。此功能不控制扫描仪，不接入纹理或纯点云。</p>
                </details>
              </div>

              <div className="rounded-[10px] bg-[#1A1D20] border border-[#262B30] p-lg flex flex-col gap-md">
                <h3 className="font-label text-[13px] text-[#BBC0C5]">格式适配器支持范围</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-sm font-caption text-[12px]">
                  <div className="p-md rounded-[8px] bg-[#141617] border border-[#262B30] flex justify-between">
                    <span className="text-[#F0EEE9] font-technical">{connection ? 'GLB 单文件' : 'GLB / glTF 2.0'}</span>
                    <span className="text-[#85D4AE]">优先预览与交付</span>
                  </div>
                  <div className="p-md rounded-[8px] bg-[#141617] border border-[#262B30] flex justify-between">
                    <span className="text-[#F0EEE9] font-technical">{connection ? 'OBJ 几何' : 'OBJ + MTL + PNG'}</span>
                    <span className="text-[#85D4AE]">{connection ? '不加载外部材质' : '成组校验支持'}</span>
                  </div>
                  <div className="p-md rounded-[8px] bg-[#141617] border border-[#262B30] flex justify-between">
                    <span className="text-[#F0EEE9] font-technical">STL (Binary / ASCII)</span>
                    <span className="text-[#F3C677]">无纹理 · 需确认单位</span>
                  </div>
                  <div className="p-md rounded-[8px] bg-[#141617] border border-[#262B30] flex justify-between">
                    <span className="text-[#F0EEE9] font-technical">PLY 网格</span>
                    <span className="text-[#85D4AE]">三角 / 凸共面四边面 · 非点云</span>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}

        {/* S17: Resources & AI Configuration */}
        {screen === 's17' && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-md pb-lg border-b border-[#252A2E]">
              <h1 className="font-title text-[24px] font-semibold text-[#F0EEE9]">
                资源与 AI 配置
              </h1>
              {connection?.onRefresh && <button onClick={connection.onRefresh} className="h-[36px] px-md rounded-[6px] bg-[#24282B] border border-[#33393E] text-text-primary font-label text-[13px]">刷新资源状态</button>}
            </div>

            <div className="max-w-3xl flex flex-col gap-lg">
              <section className="rounded-[10px] bg-[#1A1D20] border border-[#262B30] p-lg flex flex-col gap-md">
                <h2 className="font-heading text-[16px] font-semibold text-[#F0EEE9]">
                  几何计算与数据策略
                </h2>
                {connection ? connection.resources ? <>
                  {[['执行端', connection.resources.geometryWorker], ['模型格式', connection.resources.formats.map(value => value.toUpperCase()).join(' / ')], ['单文件上限', (connection.resources.maxUploadBytes / 1048576).toFixed(0) + ' MB'], ['对象存储', connection.resources.storage === 'UP' ? '已连接' : '未连接']].map(([name, value]) => <div key={name} className="flex items-center justify-between gap-md py-sm border-b border-[#262B30]"><span className="font-body text-[13px] text-text-secondary">{name}</span><span className="font-technical text-[12px] text-text-primary">{value}</span></div>)}
                  <p className="font-caption text-[12px] text-text-muted">资源配置由服务端维护，不在浏览器保存凭据或模拟修改计算能力。</p>
                </> : <p className="font-body text-[13px] text-text-muted">正在读取服务端资源配置…</p> : <><label className="flex items-center justify-between gap-md">
                  <span className="font-body text-[13.5px] text-[#BBC0C5]">
                    本地 CPU 几何 Worker 并发线程
                  </span>
                  <StudioSelect
                    aria-label="本地 CPU 几何 Worker 并发线程"
                    value={localComputeThreads}
                    onValueChange={setLocalComputeThreads}
                    options={['4 核 CPU', '8 核 CPU', '16 核 CPU'].map(value => ({ value, label: value }))}
                    className="h-[36px] px-sm bg-[#141617] text-[#F0EEE9] border border-[#33393E] rounded-[6px] font-label text-[13px]"
                  />
                </label>
                <label className="flex items-center justify-between gap-md">
                  <span className="font-body text-[13.5px] text-[#BBC0C5]">
                    工作草稿自动保存间隔
                  </span>
                  <StudioSelect
                    aria-label="工作草稿自动保存间隔"
                    value={autoSaveInterval}
                    onValueChange={setAutoSaveInterval}
                    options={[{ value: '2 分钟', label: '2 分钟' }, { value: '5 分钟', label: '5 分钟' }, { value: '手动保存', label: '仅手动保存' }]}
                    className="h-[36px] px-sm bg-[#141617] text-[#F0EEE9] border border-[#33393E] rounded-[6px] font-label text-[13px]"
                  />
                </label>
                <div className="pt-sm border-t border-[#262B30] flex items-center justify-between">
                  <span className="font-caption text-[12px] text-[#929CA5]">
                    原始扫描默认本地保留，不经授权不上传云端；所有采用决策需人员确认。
                  </span>
                  <span className="font-caption text-[12px] text-[#85D4AE]">本地策略生效中</span>
                </div>
                </>}
              </section>
              {connection?.resources && <section className="rounded-[10px] bg-[#1A1D20] border border-[#262B30] p-lg flex flex-col gap-md">
                <h2 className="font-heading text-[16px] font-semibold text-[#F0EEE9]">方案 Agent 与 AI 服务</h2>
                <div className="flex justify-between gap-md"><span className="font-body text-[13px] text-text-secondary">修复 Agent 编排</span><span className="font-caption text-[12px] text-primary">{connection.resources.harnessEnabled ? '已启用' : '未启用'}</span></div>
                <div className="flex justify-between gap-md"><span className="font-body text-[13px] text-text-secondary">当前规划模型</span><span className="font-technical text-[12px] text-text-primary">{connection.resources.activePlannerModel || '未配置'}</span></div>
                {Object.entries(connection.resources.providers).map(([provider, value]) => <div key={provider} className="flex justify-between gap-md py-sm border-t border-[#262B30]"><span className="font-body text-[13px] text-text-secondary">{provider === 'proxy' ? '本地模型代理' : provider === 'deepseek' ? 'DeepSeek' : provider} · {value.model || '未选择模型'}</span><span className="font-caption text-[12px] text-text-muted">{value.configured ? '凭据已配置' : '未配置'}</span></div>)}
                <p className="font-caption text-[12px] text-text-muted">{connection.resources.gpuConfigured ? 'GPU能力以实际任务为准。' : '生成式GPU环境未配置，复杂缺损进入人工复核。'} 规划服务读取结构化分析，不把语言模型输出当作修复几何；供应商未回传的费用不显示虚构金额。</p>
              </section>}
            </div>
          </>
        )}
        {connection?.footer}
      </div>
    </div>
  );
};

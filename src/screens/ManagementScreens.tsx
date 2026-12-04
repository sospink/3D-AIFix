import React, { useState } from 'react';
import { AppIcon } from '../components/AppIcon';
import { TopNavBar } from '../components/NavShell';
import { PROJECTS_LIST } from '../data/mockData';
import { ArchiveRecord, Asset, RepairRun, ScreenId } from '../types';

interface ManagementScreensProps {
  screen: 's01' | 's02' | 's13' | 's14' | 's15' | 's17';
  assets: Asset[];
  archives: ArchiveRecord[];
  activeRun: RepairRun;
  onNavigate: (screen: ScreenId) => void;
  onSelectAssetAndNavigate: (assetId: string, screen: ScreenId) => void;
}

export const ManagementScreens: React.FC<ManagementScreensProps> = ({
  screen,
  assets,
  archives,
  activeRun,
  onNavigate,
  onSelectAssetAndNavigate,
}) => {
  const [syncConfigured, setSyncConfigured] = useState(false);
  const [localComputeThreads, setLocalComputeThreads] = useState('8 核 CPU');
  const [autoSaveInterval, setAutoSaveInterval] = useState('5 分钟');

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <TopNavBar currentScreen={screen} onNavigate={onNavigate} />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* S01: Overview */}
        {screen === 's01' && (
          <>
            <header className="h-[56px] shrink-0 bg-surface border-b border-border-subtle px-xl flex items-center justify-between gap-md">
              <div className="flex items-center gap-md">
                <h1 className="font-title text-title text-text-primary">工作概览</h1>
                <span className="font-caption text-caption text-text-muted">
                  RE:FORM 数字修复工作台
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('s05-1')}
                className="h-[40px] px-md bg-primary hover:bg-primary-hover text-on-primary rounded-sm font-label text-label inline-flex items-center gap-xs transition-colors duration-state-change"
              >
                <AppIcon name="upload_file" size={18} />
                <span>导入模型</span>
              </button>
            </header>

            <main className="flex-1 p-xl flex flex-col gap-xl max-w-6xl">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-md">
                <div className="p-lg rounded-md bg-surface border border-border-subtle flex flex-col gap-xs">
                  <span className="font-caption text-caption text-text-muted">资产总量</span>
                  <span className="font-display text-[28px] font-semibold text-text-primary tabular-nums">
                    {assets.length}
                  </span>
                  <span className="font-caption text-caption text-text-secondary">
                    日用品验证集与本地导入
                  </span>
                </div>
                <div className="p-lg rounded-md bg-surface border border-border-subtle flex flex-col gap-xs">
                  <span className="font-caption text-caption text-text-muted">待制定 / 待确认</span>
                  <span className="font-display text-[28px] font-semibold text-primary tabular-nums">
                    {
                      assets.filter(
                        (a) => a.status === 'plan_pending' || a.status === 'boundary_pending'
                      ).length
                    }
                  </span>
                  <span className="font-caption text-caption text-text-secondary">
                    需确认边界或修复方案
                  </span>
                </div>
                <div className="p-lg rounded-md bg-surface border border-border-subtle flex flex-col gap-xs">
                  <span className="font-caption text-caption text-text-muted">待人工评审</span>
                  <span className="font-display text-[28px] font-semibold text-success tabular-nums">
                    {assets.filter((a) => a.status === 'review_pending').length}
                  </span>
                  <span className="font-caption text-caption text-text-secondary">
                    几何检查已通过
                  </span>
                </div>
                <div className="p-lg rounded-md bg-surface border border-border-subtle flex flex-col gap-xs">
                  <span className="font-caption text-caption text-text-muted">已采用归档</span>
                  <span className="font-display text-[28px] font-semibold text-text-primary tabular-nums">
                    {archives.length}
                  </span>
                  <span className="font-caption text-caption text-text-secondary">
                    只读快照已留存
                  </span>
                </div>
              </div>

              <section className="flex flex-col gap-md">
                <div className="flex items-center justify-between">
                  <h2 className="font-heading text-heading text-text-primary">近期资产与待办</h2>
                  <button
                    type="button"
                    onClick={() => onNavigate('s04')}
                    className="font-label text-label text-primary hover:underline"
                  >
                    进入资产库
                  </button>
                </div>
                <div className="bg-surface border border-border-subtle rounded-md divide-y divide-border-subtle">
                  {assets.map((asset) => (
                    <div
                      key={asset.id}
                      className="p-md flex items-center justify-between gap-md hover:bg-surface-hover/40 transition-colors duration-state-change"
                    >
                      <div className="flex flex-col gap-xs">
                        <div className="flex items-center gap-sm">
                          <span className="font-label text-label text-text-primary">
                            {asset.displayTitle}
                          </span>
                          <span className="font-technical text-technical text-text-muted">
                            {asset.version}
                          </span>
                        </div>
                        <span className="font-caption text-caption text-text-muted">
                          {asset.project} · {asset.dimensionsSummary}
                        </span>
                      </div>
                      <div className="flex items-center gap-md">
                        <span className="font-caption text-caption text-text-secondary">
                          {asset.statusLabel}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onSelectAssetAndNavigate(asset.id, asset.targetScreen)
                          }
                          className="h-[32px] px-sm rounded-xs bg-surface-raised hover:bg-surface-hover border border-border-subtle text-text-primary font-label text-label"
                        >
                          {asset.actionLabel}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </main>
          </>
        )}

        {/* S02: Projects */}
        {screen === 's02' && (
          <>
            <header className="h-[56px] shrink-0 bg-surface border-b border-border-subtle px-xl flex items-center justify-between">
              <div className="flex items-center gap-md">
                <h1 className="font-title text-title text-text-primary">项目</h1>
                <span className="font-caption text-caption text-text-muted">
                  共 {PROJECTS_LIST.length} 个模型修复项目
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('s04')}
                className="h-[36px] px-md bg-surface-raised hover:bg-surface-hover border border-border-subtle text-text-primary rounded-sm font-label text-label"
              >
                浏览全部资产
              </button>
            </header>

            <main className="flex-1 p-xl grid grid-cols-1 lg:grid-cols-2 gap-lg content-start max-w-5xl">
              {PROJECTS_LIST.map((proj) => (
                <article
                  key={proj.id}
                  className="bg-surface border border-border-subtle rounded-md p-lg flex flex-col gap-md"
                >
                  <div className="flex items-start justify-between gap-md">
                    <div>
                      <span className="font-technical text-technical text-text-muted">
                        {proj.id}
                      </span>
                      <h2 className="font-heading text-heading text-text-primary">{proj.name}</h2>
                    </div>
                    <span className="font-caption text-caption text-text-muted">
                      负责人：{proj.lead}
                    </span>
                  </div>
                  <p className="font-body text-body text-text-secondary">{proj.description}</p>
                  <div className="grid grid-cols-3 gap-sm pt-sm border-t border-border-subtle font-technical text-technical tabular-nums">
                    <div>
                      <div className="font-caption text-caption text-text-muted">资产数</div>
                      <div className="text-text-primary">{proj.assetCount}</div>
                    </div>
                    <div>
                      <div className="font-caption text-caption text-text-muted">待评审</div>
                      <div className="text-primary">{proj.pendingReview}</div>
                    </div>
                    <div>
                      <div className="font-caption text-caption text-text-muted">已归档</div>
                      <div className="text-success">{proj.archivedCount}</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-sm border-t border-border-subtle">
                    <span className="font-caption text-caption text-text-muted">
                      更新于 {proj.updatedAt}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate('s04')}
                      className="h-[32px] px-sm rounded-xs bg-surface-raised hover:bg-surface-hover border border-border-subtle text-text-primary font-label text-label"
                    >
                      查看项目资产
                    </button>
                  </div>
                </article>
              ))}
            </main>
          </>
        )}

        {/* S14: Runs */}
        {screen === 's14' && (
          <>
            <header className="h-[56px] shrink-0 bg-surface border-b border-border-subtle px-xl flex items-center justify-between">
              <div className="flex items-center gap-md">
                <h1 className="font-title text-title text-text-primary">修复任务</h1>
                <span className="font-caption text-caption text-text-muted">
                  本地 CPU 几何计算队列
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('s09')}
                className="h-[36px] px-md bg-primary hover:bg-primary-hover text-on-primary rounded-sm font-label text-label"
              >
                查看当前任务 {activeRun.id}
              </button>
            </header>

            <main className="flex-1 p-xl max-w-5xl flex flex-col gap-md">
              <div className="bg-surface border border-border-subtle rounded-md overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border-subtle bg-surface-raised/60 font-caption text-caption text-text-muted">
                      <th className="py-sm px-md font-medium">任务编号</th>
                      <th className="py-sm px-md font-medium">目标资产</th>
                      <th className="py-sm px-md font-medium">方案</th>
                      <th className="py-sm px-md font-medium">执行位置</th>
                      <th className="py-sm px-md font-medium">状态</th>
                      <th className="py-sm px-md font-medium text-right">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle font-body text-body">
                    <tr className="hover:bg-surface-hover/40">
                      <td className="py-md px-md font-technical text-technical text-primary">
                        {activeRun.id}
                      </td>
                      <td className="py-md px-md text-text-primary">{activeRun.assetTitle}</td>
                      <td className="py-md px-md font-technical text-technical text-text-secondary">
                        {activeRun.planId}
                      </td>
                      <td className="py-md px-md text-text-secondary">
                        {activeRun.executionLocation}
                      </td>
                      <td className="py-md px-md">
                        <span
                          className={`font-caption text-caption ${
                            activeRun.status === 'completed'
                              ? 'text-success'
                              : activeRun.status === 'cancelled'
                              ? 'text-error'
                              : 'text-primary'
                          }`}
                        >
                          {activeRun.status === 'completed'
                            ? '已完成 · 待评审'
                            : activeRun.status === 'cancelled'
                            ? '已取消'
                            : '运行中'}
                        </span>
                      </td>
                      <td className="py-md px-md text-right">
                        <button
                          type="button"
                          onClick={() => onNavigate('s09')}
                          className="px-sm py-xs rounded-xs bg-surface-raised hover:bg-surface-hover border border-border-subtle font-label text-label text-text-primary"
                        >
                          查看详情
                        </button>
                      </td>
                    </tr>
                    <tr className="hover:bg-surface-hover/40">
                      <td className="py-md px-md font-technical text-technical text-text-secondary">
                        run-r06
                      </td>
                      <td className="py-md px-md text-text-primary">收纳盒盖 · LID-001</td>
                      <td className="py-md px-md font-technical text-technical text-text-secondary">
                        plan-p02
                      </td>
                      <td className="py-md px-md text-text-secondary">本地 CPU 几何</td>
                      <td className="py-md px-md font-caption text-caption text-success">
                        已完成 · 待评审
                      </td>
                      <td className="py-md px-md text-right">
                        <button
                          type="button"
                          onClick={() => onSelectAssetAndNavigate('LID-001', 's10')}
                          className="px-sm py-xs rounded-xs bg-surface-raised hover:bg-surface-hover border border-border-subtle font-label text-label text-text-primary"
                        >
                          进入评审
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </main>
          </>
        )}

        {/* S13: Archives */}
        {screen === 's13' && (
          <>
            <header className="h-[56px] shrink-0 bg-surface border-b border-border-subtle px-xl flex items-center justify-between">
              <div className="flex items-center gap-md">
                <h1 className="font-title text-title text-text-primary">归档中心</h1>
                <span className="font-caption text-caption text-text-muted tabular-nums">
                  共 {archives.length} 份已采用不可变归档版本
                </span>
              </div>
            </header>

            <main className="flex-1 p-xl max-w-5xl flex flex-col gap-md">
              <div className="bg-surface border border-border-subtle rounded-md divide-y divide-border-subtle">
                {archives.map((arc) => (
                  <div key={arc.id} className="p-lg flex flex-col gap-sm">
                    <div className="flex flex-wrap items-center justify-between gap-md">
                      <div className="flex items-center gap-sm">
                        <span className="font-technical text-technical text-primary">
                          {arc.id}
                        </span>
                        <span className="font-heading text-workspace-title text-text-primary">
                          {arc.assetTitle}
                        </span>
                        <span className="px-sm py-xs rounded-sm bg-background border border-border-subtle font-technical text-technical text-success">
                          采用 {arc.adoptedVersion}
                        </span>
                      </div>
                      <span className="font-technical text-technical text-text-muted tabular-nums">
                        {arc.decisionDate} · {arc.fileSize}
                      </span>
                    </div>
                    <p className="font-body text-body text-text-secondary">{arc.notes}</p>
                    <div className="font-caption text-caption text-text-muted">
                      评审人：{arc.reviewer} · 检查报告：{arc.reportId}
                    </div>
                  </div>
                ))}
              </div>
            </main>
          </>
        )}

        {/* S15: Sources & Acquisition */}
        {screen === 's15' && (
          <>
            <header className="h-[56px] shrink-0 bg-surface border-b border-border-subtle px-xl flex items-center justify-between">
              <div className="flex items-center gap-md">
                <h1 className="font-title text-title text-text-primary">采集与接入</h1>
                <span className="font-caption text-caption text-text-muted">
                  本地同步服务与文件适配器说明
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('s05-1')}
                className="h-[36px] px-md bg-primary hover:bg-primary-hover text-on-primary rounded-sm font-label text-label"
              >
                手动上传导入
              </button>
            </header>

            <main className="flex-1 p-xl max-w-4xl flex flex-col gap-lg">
              <div className="p-lg rounded-md bg-surface border border-border-subtle flex items-start justify-between gap-md">
                <div className="flex flex-col gap-xs">
                  <h2 className="font-heading text-heading text-text-primary">
                    本机导出目录同步服务
                  </h2>
                  <p className="font-body text-body text-text-secondary">
                    当前状态：
                    <span className={syncConfigured ? 'text-success ml-xs' : 'text-warning ml-xs'}>
                      {syncConfigured ? '已绑定本地监听目录 (/scans/export)' : '未配置 · 扫描仪未直连'}
                    </span>
                  </p>
                  <p className="font-caption text-caption text-text-muted">
                    所有扫描与几何处理默认在本地执行，不自动上传原始网格至外部云端。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSyncConfigured((v) => !v)}
                  className="h-[36px] px-md rounded-sm bg-surface-raised hover:bg-surface-hover border border-border-control text-text-primary font-label text-label shrink-0"
                >
                  {syncConfigured ? '断开目录监听' : '配置测试目录'}
                </button>
              </div>

              <div className="bg-surface border border-border-subtle rounded-md p-lg flex flex-col gap-sm">
                <h3 className="font-label text-label text-text-secondary">格式支持矩阵</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-sm font-caption text-caption">
                  <div className="p-md rounded-sm bg-background border border-border-subtle flex justify-between">
                    <span className="text-text-primary font-technical">GLB / glTF 2.0</span>
                    <span className="text-success">优先支持（含材质）</span>
                  </div>
                  <div className="p-md rounded-sm bg-background border border-border-subtle flex justify-between">
                    <span className="text-text-primary font-technical">OBJ + MTL + PNG</span>
                    <span className="text-success">成组校验支持</span>
                  </div>
                  <div className="p-md rounded-sm bg-background border border-border-subtle flex justify-between">
                    <span className="text-text-primary font-technical">STL (Binary / ASCII)</span>
                    <span className="text-warning">无纹理 · 需确认单位</span>
                  </div>
                  <div className="p-md rounded-sm bg-background border border-border-subtle flex justify-between">
                    <span className="text-text-muted font-technical">PLY / 点云</span>
                    <span className="text-text-muted">适配器未启用</span>
                  </div>
                </div>
              </div>
            </main>
          </>
        )}

        {/* S17: System Settings */}
        {screen === 's17' && (
          <>
            <header className="h-[56px] shrink-0 bg-surface border-b border-border-subtle px-xl flex items-center justify-between">
              <h1 className="font-title text-title text-text-primary">系统设置</h1>
            </header>

            <main className="flex-1 p-xl max-w-3xl flex flex-col gap-lg">
              <section className="bg-surface border border-border-subtle rounded-md p-lg flex flex-col gap-md">
                <h2 className="font-heading text-heading text-text-primary">本地计算与存储策略</h2>
                <label className="flex items-center justify-between gap-md">
                  <span className="font-body text-body text-text-secondary">几何计算并发线程</span>
                  <select
                    value={localComputeThreads}
                    onChange={(e) => setLocalComputeThreads(e.target.value)}
                    className="h-[36px] px-sm bg-background text-text-primary border border-border-control rounded-sm font-label text-label"
                  >
                    <option value="4 核 CPU">4 核 CPU</option>
                    <option value="8 核 CPU">8 核 CPU</option>
                    <option value="16 核 CPU">16 核 CPU</option>
                  </select>
                </label>
                <label className="flex items-center justify-between gap-md">
                  <span className="font-body text-body text-text-secondary">工作版本自动保存频率</span>
                  <select
                    value={autoSaveInterval}
                    onChange={(e) => setAutoSaveInterval(e.target.value)}
                    className="h-[36px] px-sm bg-background text-text-primary border border-border-control rounded-sm font-label text-label"
                  >
                    <option value="2 分钟">2 分钟</option>
                    <option value="5 分钟">5 分钟</option>
                    <option value="手动保存">仅手动保存</option>
                  </select>
                </label>
                <div className="pt-sm border-t border-border-subtle flex items-center justify-between">
                  <span className="font-caption text-caption text-text-muted">
                    所有修复决策需经人工确认，系统不会自动覆盖原始扫描文件。
                  </span>
                  <span className="font-caption text-caption text-success">策略已生效</span>
                </div>
              </section>
            </main>
          </>
        )}
      </div>
    </div>
  );
};

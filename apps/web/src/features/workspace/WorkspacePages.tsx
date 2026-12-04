import React, { useState } from 'react';
import { AppIcon } from '../../components/AppIcon';
import { StudioAssetArtwork } from '../../components/StudioAssetArtwork';
import { PROJECTS_LIST } from '../../demo/fixtures';
import { ArchiveRecord, Asset, RepairRun, ScreenId } from '../../types';

interface WorkspacePagesProps {
  screen: 's01' | 's02' | 's13' | 's14' | 's15' | 's17';
  assets: Asset[];
  archives: ArchiveRecord[];
  activeRun: RepairRun;
  onNavigate: (screen: ScreenId) => void;
  onSelectAssetAndNavigate: (assetId: string, screen: ScreenId) => void;
}

export const WorkspacePages: React.FC<WorkspacePagesProps> = ({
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

  const pendingActionCount = assets.filter(
    (a) => a.status === 'plan_pending' || a.status === 'boundary_pending'
  ).length;
  const pendingReviewCount = assets.filter((a) => a.status === 'review_pending').length;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#141617]">
      <div className="max-w-[1280px] mx-auto px-lg sm:px-xxl py-xl flex flex-col gap-xl">
        {/* S01: Overview — Editorial Continue Working & Pending Actions (No KPI card wall) */}
        {screen === 's01' && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-md pb-lg border-b border-[#252A2E]">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-baseline gap-md">
                  <h1 className="font-title text-[24px] font-semibold text-[#F0EEE9]">工作概览</h1>
                  <div className="flex items-center gap-sm font-caption text-[12.5px] text-[#929CA5] tabular-nums">
                    <span>资产 {assets.length}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#EDB263]">待确认 {pendingActionCount}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#85D4AE]">待评审 {pendingReviewCount}</span>
                    <span aria-hidden="true">·</span>
                    <span>已归档 {archives.length}</span>
                  </div>
                </div>
                <p className="font-body text-[13.5px] text-[#929CA5]">
                  继续处理进行中的模型资产，或跟进待确认方案与候选评审。
                </p>
              </div>
              <button
                type="button"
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
                <div className="rounded-[10px] bg-[#1A1D20] border border-[#262B30] divide-y divide-[#252A2F]">
                  {assets.map((asset) => (
                    <div
                      key={asset.id}
                      className="px-lg py-md flex items-center justify-between gap-md hover:bg-[#22262A]/60 transition-colors"
                    >
                      <div className="flex items-center gap-md min-w-0">
                        <div className="w-[46px] h-[36px] rounded-[6px] bg-[#141617] border border-[#2B3136] flex items-center justify-center shrink-0 overflow-hidden">
                          <StudioAssetArtwork assetId={asset.id} variant="damaged" className="w-[42px] h-[32px]" />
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
                </div>
              </section>

              {/* Right Column: Pending Actions & Active Run */}
              <aside className="flex flex-col gap-lg">
                <section className="flex flex-col gap-sm">
                  <h2 className="font-heading text-[16px] font-semibold text-[#F0EEE9]">
                    待我处理
                  </h2>
                  <div className="rounded-[10px] bg-[#1A1D20] border border-[#262B30] divide-y divide-[#252A2F]">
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
                  </div>
                </section>

                <section className="flex flex-col gap-sm">
                  <div className="flex items-center justify-between">
                    <h2 className="font-heading text-[16px] font-semibold text-[#F0EEE9]">
                      运行中任务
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
                    <div className="flex items-center justify-between">
                      <span className="font-technical text-[12px] text-[#EDB263]">
                        {activeRun.id}
                      </span>
                      <span className="font-caption text-[11.5px] text-[#BBC0C5]">
                        {activeRun.executionLocation}
                      </span>
                    </div>
                    <div className="font-label text-[13px] text-[#F0EEE9]">
                      {activeRun.assetTitle}
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('s09')}
                      className="h-[32px] px-sm rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] text-[#F0EEE9] font-label text-[12px] self-start"
                    >
                      查看执行事件流
                    </button>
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
                  共 {PROJECTS_LIST.length} 个修复项目
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('s04')}
                className="h-[36px] px-md rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] text-[#F0EEE9] font-label text-[13px]"
              >
                浏览全部资产
              </button>
            </div>

            <div className="rounded-[10px] bg-[#1A1D20] border border-[#262B30] divide-y divide-[#252A2F]">
              {PROJECTS_LIST.map((proj) => (
                <article
                  key={proj.id}
                  className="p-lg flex flex-col md:flex-row md:items-center justify-between gap-lg hover:bg-[#22262A]/50 transition-colors"
                >
                  <div className="flex flex-col gap-1 max-w-2xl">
                    <div className="flex items-center gap-sm">
                      <span className="font-technical text-[11.5px] text-[#929CA5]">
                        {proj.id}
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
                      最近活动：{proj.updatedAt}
                    </span>
                  </div>
                  <div className="flex items-center gap-lg shrink-0">
                    <div className="flex items-center gap-md font-technical text-[12px] tabular-nums">
                      <span className="text-[#BBC0C5]">资产 {proj.assetCount}</span>
                      <span className="text-[#EDB263]">待评审 {proj.pendingReview}</span>
                      <span className="text-[#85D4AE]">归档 {proj.archivedCount}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('s04')}
                      className="h-[34px] px-md rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] text-[#F0EEE9] font-label text-[12.5px]"
                    >
                      查看项目资产
                    </button>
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
                    演示流程列表 · 未连接计算服务，流程完成与采用独立展示
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('s09')}
                className="h-[38px] px-md rounded-[6px] btn-primary-craft font-label text-[13px] font-medium"
              >
                查看运行任务 {activeRun.id}
              </button>
            </div>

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
                  <tr className="h-[54px] hover:bg-[#22262A]/60 transition-colors">
                    <td className="py-sm px-lg font-technical text-[12px] text-[#EDB263]">
                      {activeRun.id}
                    </td>
                    <td className="py-sm px-md text-[#F0EEE9]">{activeRun.assetTitle}</td>
                    <td className="py-sm px-md font-technical text-[12px] text-[#BBC0C5]">
                      {activeRun.planId} · {activeRun.inputVersion}
                    </td>
                    <td className="py-sm px-md text-[#BBC0C5]">{activeRun.executionLocation}</td>
                    <td className="py-sm px-md">
                      <span
                        className={`font-caption text-[12px] ${
                          activeRun.status === 'completed'
                            ? 'text-[#85D4AE]'
                            : activeRun.status === 'cancelled'
                            ? 'text-[#F28F85]'
                            : 'text-[#EDB263]'
                        }`}
                      >
                        {activeRun.status === 'completed'
                          ? '已完成 · 待评审'
                          : activeRun.status === 'cancelled'
                          ? '已取消'
                          : '运行中'}
                      </span>
                    </td>
                    <td className="py-sm px-lg text-right">
                      <button
                        type="button"
                        onClick={() => onNavigate('s09')}
                        className="h-[30px] px-sm rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] font-label text-[12px] text-[#F0EEE9]"
                      >
                        查看事件流
                      </button>
                    </td>
                  </tr>
                  <tr className="h-[54px] hover:bg-[#22262A]/60 transition-colors">
                    <td className="py-sm px-lg font-technical text-[12px] text-[#BBC0C5]">
                      run-r06
                    </td>
                    <td className="py-sm px-md text-[#F0EEE9]">收纳盒盖 · LID-001</td>
                    <td className="py-sm px-md font-technical text-[12px] text-[#BBC0C5]">
                      plan-p02 · v04
                    </td>
                    <td className="py-sm px-md text-[#BBC0C5]">本地 CPU 几何</td>
                    <td className="py-sm px-md font-caption text-[12px] text-[#85D4AE]">
                      已完成 · 待评审
                    </td>
                    <td className="py-sm px-lg text-right">
                      <button
                        type="button"
                        onClick={() => onSelectAssetAndNavigate('LID-001', 's10')}
                        className="h-[30px] px-sm rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] font-label text-[12px] text-[#F0EEE9]"
                      >
                        进入评审
                      </button>
                    </td>
                  </tr>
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
                  共 {archives.length} 份不可变归档快照
                </span>
              </div>
            </div>

            <div className="rounded-[10px] bg-[#1A1D20] border border-[#262B30] divide-y divide-[#252A2F]">
              {archives.map((arc) => (
                <div
                  key={arc.id}
                  className="p-lg flex flex-col gap-sm hover:bg-[#22262A]/40 transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-md">
                    <div className="flex items-center gap-sm">
                      <span className="font-technical text-[12px] text-[#EDB263]">{arc.id}</span>
                      <span className="font-heading text-[15px] font-semibold text-[#F0EEE9]">
                        {arc.assetTitle}
                      </span>
                      <span className="px-2 py-[2px] rounded-full bg-[#1C2A24] border border-[#85D4AE]/30 font-technical text-[11px] text-[#85D4AE]">
                        采用 {arc.adoptedVersion}
                      </span>
                    </div>
                    <span className="font-technical text-[12px] text-[#929CA5] tabular-nums">
                      {arc.decisionDate} · {arc.fileSize}
                    </span>
                  </div>
                  <p className="font-body text-[13px] text-[#BBC0C5]">{arc.notes}</p>
                  <div className="font-caption text-[12px] text-[#929CA5]">
                    采用人：{arc.reviewer} · 检查报告：{arc.reportId} · 原始输入只读留存
                  </div>
                </div>
              ))}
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
              >
                手动上传导入
              </button>
            </div>

            <div className="max-w-4xl flex flex-col gap-lg">
              <div className="p-lg rounded-[10px] bg-[#1A1D20] border border-[#262B30] flex flex-wrap items-start justify-between gap-md">
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-sm">
                    <h2 className="font-heading text-[16px] font-semibold text-[#F0EEE9]">
                      本机导出目录同步服务
                    </h2>
                    <span className="px-2 py-[2px] rounded-full bg-[#24282B] border border-[#33393E] font-caption text-[11px] text-[#929CA5]">
                      平台未直接连接扫描仪
                    </span>
                  </div>
                  <p className="font-body text-[13px] text-[#BBC0C5]">
                    同步服务状态：
                    <span className={syncConfigured ? 'text-[#85D4AE] ml-1' : 'text-[#F3C677] ml-1'}>
                      {syncConfigured ? '已绑定测试目录 (/scans/export)' : '未配置'}
                    </span>
                  </p>
                  <p className="font-caption text-[12px] text-[#929CA5]">
                    请先在原厂扫描软件中完成扫描并导出 GLB / OBJ / STL 文件，再通过导入向导接入。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSyncConfigured((v) => !v)}
                  className="h-[36px] px-md rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] text-[#F0EEE9] font-label text-[12.5px] shrink-0"
                >
                  {syncConfigured ? '断开测试目录' : '模拟配置目录'}
                </button>
              </div>

              <div className="rounded-[10px] bg-[#1A1D20] border border-[#262B30] p-lg flex flex-col gap-md">
                <h3 className="font-label text-[13px] text-[#BBC0C5]">格式适配器支持范围</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-sm font-caption text-[12px]">
                  <div className="p-md rounded-[8px] bg-[#141617] border border-[#262B30] flex justify-between">
                    <span className="text-[#F0EEE9] font-technical">GLB / glTF 2.0</span>
                    <span className="text-[#85D4AE]">优先预览与交付</span>
                  </div>
                  <div className="p-md rounded-[8px] bg-[#141617] border border-[#262B30] flex justify-between">
                    <span className="text-[#F0EEE9] font-technical">OBJ + MTL + PNG</span>
                    <span className="text-[#85D4AE]">成组校验支持</span>
                  </div>
                  <div className="p-md rounded-[8px] bg-[#141617] border border-[#262B30] flex justify-between">
                    <span className="text-[#F0EEE9] font-technical">STL (Binary / ASCII)</span>
                    <span className="text-[#F3C677]">无纹理 · 需确认单位</span>
                  </div>
                  <div className="p-md rounded-[8px] bg-[#141617] border border-[#262B30] flex justify-between">
                    <span className="text-[#929CA5] font-technical">PLY / 点云</span>
                    <span className="text-[#929CA5]">适配器未启用</span>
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
            </div>

            <div className="max-w-3xl flex flex-col gap-lg">
              <section className="rounded-[10px] bg-[#1A1D20] border border-[#262B30] p-lg flex flex-col gap-md">
                <h2 className="font-heading text-[16px] font-semibold text-[#F0EEE9]">
                  几何计算与数据策略
                </h2>
                <label className="flex items-center justify-between gap-md">
                  <span className="font-body text-[13.5px] text-[#BBC0C5]">
                    本地 CPU 几何 Worker 并发线程
                  </span>
                  <select
                    value={localComputeThreads}
                    onChange={(e) => setLocalComputeThreads(e.target.value)}
                    className="h-[36px] px-sm bg-[#141617] text-[#F0EEE9] border border-[#33393E] rounded-[6px] font-label text-[13px]"
                  >
                    <option value="4 核 CPU">4 核 CPU</option>
                    <option value="8 核 CPU">8 核 CPU</option>
                    <option value="16 核 CPU">16 核 CPU</option>
                  </select>
                </label>
                <label className="flex items-center justify-between gap-md">
                  <span className="font-body text-[13.5px] text-[#BBC0C5]">
                    工作草稿自动保存间隔
                  </span>
                  <select
                    value={autoSaveInterval}
                    onChange={(e) => setAutoSaveInterval(e.target.value)}
                    className="h-[36px] px-sm bg-[#141617] text-[#F0EEE9] border border-[#33393E] rounded-[6px] font-label text-[13px]"
                  >
                    <option value="2 分钟">2 分钟</option>
                    <option value="5 分钟">5 分钟</option>
                    <option value="手动保存">仅手动保存</option>
                  </select>
                </label>
                <div className="pt-sm border-t border-[#262B30] flex items-center justify-between">
                  <span className="font-caption text-[12px] text-[#929CA5]">
                    原始扫描默认本地保留，不经授权不上传云端；所有采用决策需人员确认。
                  </span>
                  <span className="font-caption text-[12px] text-[#85D4AE]">本地策略生效中</span>
                </div>
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

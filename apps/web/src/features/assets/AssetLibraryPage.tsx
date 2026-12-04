import React, { useMemo } from 'react';
import { AppIcon, IconName } from '../../components/AppIcon';
import { AssetShowcaseCard } from '../../components/AssetShowcaseCard';
import { SlidingTabs } from '../../components/SlidingTabs';
import { StudioAssetArtwork } from '../../components/StudioAssetArtwork';
import { Asset, AssetStatus, AssetsFilterState, ScreenId } from '../../types';

interface AssetLibraryPageProps {
  assets: Asset[];
  filters: AssetsFilterState;
  onUpdateFilters: (patch: Partial<AssetsFilterState>) => void;
  onNavigate: (screen: ScreenId) => void;
  onSelectAssetAndNavigate: (assetId: string, screen: ScreenId) => void;
}

const STATUS_META: Record<AssetStatus, { icon: IconName; colorClass: string }> = {
  plan_pending: { icon: 'auto_fix_high', colorClass: 'text-[#EDB263]' },
  review_pending: { icon: 'check_circle', colorClass: 'text-[#85D4AE]' },
  boundary_pending: { icon: 'analytics', colorClass: 'text-[#F3C677]' },
  rejected: { icon: 'cancel', colorClass: 'text-[#F28F85]' },
  archived: { icon: 'inventory_2', colorClass: 'text-[#85D4AE]' },
  running: { icon: 'autorenew', colorClass: 'text-[#EDB263]' },
};

const SOURCE_OPTIONS = ['全部来源', '设计示意', '合成验证', '真实扫描', '本地导入'] as const;

export const AssetLibraryPage: React.FC<AssetLibraryPageProps> = ({
  assets,
  filters,
  onUpdateFilters,
  onNavigate,
  onSelectAssetAndNavigate,
}) => {
  const { searchQuery, projectFilter, sourceFilter, statusFilter, viewMode } = filters;

  const projects = useMemo(
    () => ['全部项目', ...Array.from(new Set(assets.map((a) => a.project)))],
    [assets]
  );

  const filteredAssets = useMemo(() => {
    return assets.filter((asset) => {
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        asset.displayTitle.toLowerCase().includes(q) ||
        asset.id.toLowerCase().includes(q) ||
        asset.methodName.toLowerCase().includes(q);

      const matchesProject =
        projectFilter === '全部项目' || asset.project === projectFilter;

      const matchesSource =
        sourceFilter === '全部来源' || asset.sourceType === sourceFilter;

      let matchesStatus = true;
      if (statusFilter === '方案待确认') matchesStatus = asset.status === 'plan_pending';
      else if (statusFilter === '待评审') matchesStatus = asset.status === 'review_pending';
      else if (statusFilter === '边界待确认') matchesStatus = asset.status === 'boundary_pending';
      else if (statusFilter === '已归档') matchesStatus = asset.status === 'archived';
      else if (statusFilter === '已驳回') matchesStatus = asset.status === 'rejected';

      return matchesSearch && matchesProject && matchesSource && matchesStatus;
    });
  }, [assets, searchQuery, projectFilter, sourceFilter, statusFilter]);

  const hasActiveFilter =
    searchQuery.trim() !== '' ||
    projectFilter !== '全部项目' ||
    sourceFilter !== '全部来源' ||
    statusFilter !== '全部状态';

  const resetFilters = () => {
    onUpdateFilters({
      searchQuery: '',
      projectFilter: '全部项目',
      sourceFilter: '全部来源',
      statusFilter: '全部状态',
    });
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#141617]">
      <div className="max-w-[1380px] mx-auto px-lg sm:px-xxl py-xl flex flex-col gap-xl">
        {/* Editorial Page Header — No redundant nested header bar or KPI card wall */}
        <div className="flex flex-wrap items-end justify-between gap-md pb-lg border-b border-[#252A2E]">
          <div className="flex flex-col gap-1">
            <div className="flex items-baseline gap-md">
              <h1 className="font-title text-[24px] font-semibold text-[#F0EEE9] tracking-tight">
                资产库
              </h1>
              <span className="font-caption text-[13px] text-[#929CA5] tabular-nums">
                {filteredAssets.length} / {assets.length} 项模型资产
              </span>
            </div>
            <p className="font-body text-[13.5px] text-[#929CA5]">
              统一三分之四视角模型陈列；来源标签明确区分「合成验证」与「真实扫描」。
            </p>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('s05-1')}
            className="h-[40px] px-lg rounded-[6px] btn-primary-craft font-label text-[13px] font-medium inline-flex items-center gap-xs whitespace-nowrap shrink-0"
          >
            <AppIcon name="upload_file" size={16} />
            <span>导入模型</span>
          </button>
        </div>

        {/* Clean Restrained Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-md">
          <div className="flex flex-wrap items-center gap-sm">
            {/* Search Input */}
            <div className="relative">
              <AppIcon
                name="search"
                size={15}
                className="text-[#929CA5] absolute left-[11px] top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onUpdateFilters({ searchQuery: e.target.value })}
                placeholder="搜索名称、编号或方法..."
                className="h-[36px] w-[228px] pl-[34px] pr-sm bg-[#1A1D20] text-[#F0EEE9] placeholder:text-[#929CA5] border border-[#33393E] focus:border-[#EDB263] rounded-[6px] font-body text-[13px] focus:outline-none transition-colors"
              />
            </div>

            {/* Source Quick Filter Pills */}
            <div className="hidden md:inline-flex items-center gap-1 p-[3px] rounded-full bg-[#181B1D] border border-[#2B3136]">
              {SOURCE_OPTIONS.map((opt) => {
                const active = sourceFilter === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => onUpdateFilters({ sourceFilter: opt })}
                    className={`h-[28px] px-sm rounded-full font-caption text-[12px] transition-colors ${
                      active
                        ? 'bg-[#262B30] text-[#F0EEE9]'
                        : 'text-[#929CA5] hover:text-[#D8DCE0]'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>

            <div className="relative">
              <select
                aria-label="筛选项目"
                value={projectFilter}
                onChange={(e) => onUpdateFilters({ projectFilter: e.target.value })}
                className="appearance-none h-[36px] pl-md pr-xl bg-[#1A1D20] text-[#F0EEE9] border border-[#33393E] focus:border-[#EDB263] rounded-[6px] font-label text-[12.5px] focus:outline-none cursor-pointer"
              >
                {projects.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <AppIcon
                name="chevron_down"
                size={14}
                className="text-[#929CA5] absolute right-[10px] top-1/2 -translate-y-1/2 pointer-events-none"
              />
            </div>

            <div className="relative">
              <select
                aria-label="筛选阶段"
                value={statusFilter}
                onChange={(e) => onUpdateFilters({ statusFilter: e.target.value })}
                className="appearance-none h-[36px] pl-md pr-xl bg-[#1A1D20] text-[#F0EEE9] border border-[#33393E] focus:border-[#EDB263] rounded-[6px] font-label text-[12.5px] focus:outline-none cursor-pointer"
              >
                <option value="全部状态">全部状态</option>
                <option value="方案待确认">方案待确认</option>
                <option value="待评审">待评审</option>
                <option value="边界待确认">边界待确认</option>
                <option value="已归档">已归档</option>
                <option value="已驳回">已驳回</option>
              </select>
              <AppIcon
                name="chevron_down"
                size={14}
                className="text-[#929CA5] absolute right-[10px] top-1/2 -translate-y-1/2 pointer-events-none"
              />
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="h-[36px] px-sm font-caption text-[12px] text-[#EDB263] hover:underline"
              >
                清除筛选
              </button>
            )}
          </div>

          {/* Sliding Segmented Grid / List Switch */}
          <SlidingTabs
            ariaLabel="切换资产视图"
            size="sm"
            fullWidth={false}
            showAmberDot={false}
            value={viewMode}
            onChange={(next) => onUpdateFilters({ viewMode: next })}
            items={[
              { id: 'grid', label: '模型陈列' },
              { id: 'list', label: '紧凑列表' },
            ]}
          />
        </div>

        {/* Asset Showcase Grid or Compact Row List */}
        {filteredAssets.length === 0 ? (
          <div className="rounded-[10px] bg-[#1A1D20] border border-[#262B30] p-xxl flex flex-col items-center justify-center text-center gap-md">
            <AppIcon name="inventory_2" size={32} className="text-[#929CA5]" />
            <div className="flex flex-col gap-1">
              <h2 className="font-heading text-[16px] text-[#F0EEE9]">当前筛选下没有匹配资产</h2>
              <p className="font-body text-[13px] text-[#929CA5]">
                当前条件：{projectFilter} · {sourceFilter} · {statusFilter}
                {searchQuery ? ` · 关键词「${searchQuery}」` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={resetFilters}
              className="h-[36px] px-md rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] border border-[#33393E] text-[#F0EEE9] font-label text-[13px]"
            >
              清除筛选
            </button>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-xl">
            {filteredAssets.map((asset) => (
              <AssetShowcaseCard
                key={asset.id}
                asset={asset}
                onSelectAssetAndNavigate={onSelectAssetAndNavigate}
              />
            ))}
          </div>
        ) : (
          <div className="rounded-[10px] bg-[#1A1D20] border border-[#262B30] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#262B30] font-caption text-[12px] text-[#929CA5]">
                  <th className="py-sm px-lg font-medium">模型资产</th>
                  <th className="py-sm px-md font-medium">所属项目</th>
                  <th className="py-sm px-md font-medium">来源</th>
                  <th className="py-sm px-md font-medium">尺寸与策略</th>
                  <th className="py-sm px-md font-medium">输入版本</th>
                  <th className="py-sm px-md font-medium">状态</th>
                  <th className="py-sm px-lg font-medium text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#24292E]">
                {filteredAssets.map((asset) => {
                  const statusMeta = STATUS_META[asset.status];
                  return (
                    <tr
                      key={asset.id}
                      className="h-[54px] hover:bg-[#22262A]/70 transition-colors duration-150"
                    >
                      <td className="py-sm px-lg">
                        <div className="flex items-center gap-sm">
                          <div className="w-[42px] h-[34px] rounded-[6px] bg-[#141617] border border-[#2B3136] shrink-0 flex items-center justify-center overflow-hidden">
                            <StudioAssetArtwork assetId={asset.id} variant="damaged" className="w-[40px] h-[30px]" />
                          </div>
                          <div className="flex flex-col">
                            <span className="font-label text-[13px] text-[#F0EEE9]">
                              {asset.name}
                            </span>
                            <span className="font-technical text-[11px] text-[#929CA5]">
                              {asset.id}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-sm px-md font-body text-[13px] text-[#BBC0C5]">
                        {asset.project}
                      </td>
                      <td className="py-sm px-md">
                        <span
                          className={`px-2 py-[2px] rounded-full border font-caption text-[11px] ${
                            asset.sourceType === '真实扫描'
                              ? 'bg-[#1A2621] border-[#85D4AE]/30 text-[#85D4AE]'
                              : 'bg-[#192128] border-[#8BC7E8]/30 text-[#8BC7E8]'
                          }`}
                        >
                          {asset.sourceType}
                        </span>
                      </td>
                      <td className="py-sm px-md font-technical text-[12px] text-[#929CA5] tabular-nums">
                        {asset.dimensionsSummary}
                      </td>
                      <td className="py-sm px-md font-technical text-[12px] text-[#D8DCE0] tabular-nums">
                        {asset.version}
                      </td>
                      <td className="py-sm px-md">
                        <span
                          className={`inline-flex items-center gap-1.5 font-caption text-[12px] ${statusMeta.colorClass}`}
                        >
                          <AppIcon name={statusMeta.icon} size={14} />
                          <span>{asset.statusLabel}</span>
                        </span>
                      </td>
                      <td className="py-sm px-lg text-right">
                        <div className="inline-flex items-center gap-xs">
                          <button
                            type="button"
                            onClick={() => onSelectAssetAndNavigate(asset.id, 's07')}
                            className="h-[30px] px-sm rounded-[6px] bg-transparent hover:bg-[#2C3135] text-[#BBC0C5] hover:text-[#F0EEE9] font-caption text-[12px] transition-colors"
                          >
                            分析
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onSelectAssetAndNavigate(asset.id, asset.targetScreen)
                            }
                            className="h-[30px] px-sm rounded-[6px] bg-[#24282B] hover:bg-[#2C3135] text-[#F0EEE9] border border-[#33393E] font-label text-[12px] transition-colors"
                          >
                            {asset.actionLabel}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { AppIcon, IconName } from '../components/AppIcon';
import { ModelImage } from '../components/ModelImage';
import { TopNavBar } from '../components/NavShell';
import { Asset, AssetStatus, ScreenId } from '../types';

interface S04AssetsProps {
  assets: Asset[];
  onNavigate: (screen: ScreenId) => void;
  onSelectAssetAndNavigate: (assetId: string, screen: ScreenId) => void;
}

const STATUS_META: Record<
  AssetStatus,
  { icon: IconName; colorClass: string }
> = {
  plan_pending: { icon: 'auto_fix_high', colorClass: 'text-primary' },
  review_pending: { icon: 'check_circle', colorClass: 'text-success' },
  boundary_pending: { icon: 'analytics', colorClass: 'text-warning' },
  rejected: { icon: 'cancel', colorClass: 'text-error' },
  archived: { icon: 'inventory_2', colorClass: 'text-success' },
  running: { icon: 'autorenew', colorClass: 'text-primary' },
};

export const S04Assets: React.FC<S04AssetsProps> = ({
  assets,
  onNavigate,
  onSelectAssetAndNavigate,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState('全部项目');
  const [sourceFilter, setSourceFilter] = useState('全部来源');
  const [statusFilter, setStatusFilter] = useState('全部状态');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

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

  const resetFilters = () => {
    setSearchQuery('');
    setProjectFilter('全部项目');
    setSourceFilter('全部来源');
    setStatusFilter('全部状态');
  };

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <TopNavBar currentScreen="s04" onNavigate={onNavigate} />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* 56px Topbar */}
        <header className="h-[56px] shrink-0 bg-surface border-b border-border-subtle px-xl flex items-center justify-between gap-md">
          <div className="flex items-center gap-md">
            <h1 className="font-title text-title text-text-primary">资产库</h1>
            <span className="font-caption text-caption text-text-muted tabular-nums">
              共 {assets.length} 项日用品模型资产
            </span>
          </div>
          <div className="flex items-center gap-sm">
            <button
              type="button"
              onClick={() => onNavigate('s05-1')}
              className="h-[40px] px-md bg-primary hover:bg-primary-hover text-on-primary rounded-sm font-label text-label inline-flex items-center gap-xs transition-colors duration-state-change whitespace-nowrap shrink-0"
            >
              <AppIcon name="upload_file" size={18} />
              <span>导入模型</span>
            </button>
          </div>
        </header>

        {/* Filter Bar & Asset Grid */}
        <main className="flex-1 p-xl flex flex-col gap-lg">
          {/* Filters */}
          <div className="flex flex-wrap items-center justify-between gap-md bg-surface p-md rounded-md border border-border-subtle">
            <div className="flex flex-wrap items-center gap-sm">
              <div className="relative">
                <AppIcon
                  name="search"
                  size={16}
                  className="text-text-muted absolute left-[10px] top-[10px] pointer-events-none"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索资产名称或编号..."
                  className="h-[36px] w-[240px] pl-xl pr-sm bg-background text-text-primary placeholder:text-text-muted border border-border-control rounded-sm font-body text-body focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
                />
              </div>
              <select
                aria-label="筛选项目"
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="h-[36px] px-sm bg-background text-text-primary border border-border-control rounded-sm font-label text-label focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
              >
                {projects.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <select
                aria-label="筛选来源"
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="h-[36px] px-sm bg-background text-text-primary border border-border-control rounded-sm font-label text-label focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="全部来源">全部来源</option>
                <option value="合成验证">合成验证</option>
                <option value="真实扫描">真实扫描</option>
                <option value="本地导入">本地导入</option>
              </select>
              <select
                aria-label="筛选阶段"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-[36px] px-sm bg-background text-text-primary border border-border-control rounded-sm font-label text-label focus:outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="全部状态">全部状态</option>
                <option value="方案待确认">方案待确认</option>
                <option value="待评审">待评审</option>
                <option value="边界待确认">边界待确认</option>
                <option value="已归档">已归档</option>
                <option value="已驳回">已驳回</option>
              </select>
            </div>

            <div className="inline-flex items-center p-xs bg-background rounded-sm border border-border-subtle gap-xs">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`h-[28px] px-sm rounded-xs font-label text-label inline-flex items-center gap-xs transition-colors duration-state-change ${
                  viewMode === 'grid'
                    ? 'bg-surface-raised text-text-primary'
                    : 'text-text-muted hover:text-text-primary'
                }`}
              >
                <AppIcon name="grid_view" size={16} />
                <span>网格</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`h-[28px] px-sm rounded-xs font-label text-label inline-flex items-center gap-xs transition-colors duration-state-change ${
                  viewMode === 'list'
                    ? 'bg-surface-raised text-text-primary'
                    : 'text-text-muted hover:text-text-primary'
                }`}
              >
                <AppIcon name="table_rows" size={16} />
                <span>列表</span>
              </button>
            </div>
          </div>

          {filteredAssets.length === 0 ? (
            <div className="bg-surface border border-border-subtle rounded-md p-xxl flex flex-col items-center justify-center text-center gap-md">
              <AppIcon name="inventory_2" size={36} className="text-text-muted" />
              <div className="flex flex-col gap-xs">
                <h2 className="font-heading text-heading text-text-primary">未找到匹配的模型资产</h2>
                <p className="font-body text-body text-text-muted">
                  尝试调整筛选条件，或点击右上角导入新的三维模型资产。
                </p>
              </div>
              <div className="flex items-center gap-sm">
                <button
                  type="button"
                  onClick={resetFilters}
                  className="h-[36px] px-md rounded-sm bg-surface-raised hover:bg-surface-hover border border-border-subtle text-text-primary font-label text-label"
                >
                  重置筛选
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('s05-1')}
                  className="h-[36px] px-md rounded-sm bg-primary hover:bg-primary-hover text-on-primary font-label text-label"
                >
                  导入模型
                </button>
              </div>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-lg">
              {filteredAssets.map((asset) => {
                const statusMeta = STATUS_META[asset.status];
                return (
                  <article
                    key={asset.id}
                    className="bg-surface border border-border-subtle hover:border-border-control transition-colors duration-state-change rounded-md overflow-hidden flex flex-col"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectAssetAndNavigate(asset.id, asset.targetScreen)}
                      className="h-[220px] bg-canvas relative flex items-center justify-center p-md border-b border-border-subtle w-full text-left cursor-pointer group"
                    >
                      <ModelImage
                        src={asset.damagedImageUrl}
                        alt={`${asset.displayTitle} 统一角度缩略图`}
                        fallbackLabel={asset.id}
                        className="w-full h-full object-contain group-hover:scale-[1.02] transition-transform duration-state-change"
                      />
                      <span className="absolute top-sm left-sm px-sm py-xs rounded-pill bg-surface-raised border border-border-subtle text-info font-caption text-caption">
                        {asset.sourceType}
                      </span>
                      <span className="absolute top-sm right-sm px-sm py-xs rounded-sm bg-background border border-border-subtle text-text-secondary font-technical text-technical tabular-nums">
                        {asset.version}
                      </span>
                    </button>
                    <div className="p-md flex flex-col gap-sm flex-1 justify-between">
                      <div className="flex flex-col gap-xs">
                        <div className="flex items-center justify-between">
                          <h2 className="font-label text-label text-text-primary">{asset.displayTitle}</h2>
                        </div>
                        <span className="font-technical text-technical text-text-muted tabular-nums">
                          {asset.dimensionsSummary}
                        </span>
                      </div>
                      <div className="flex items-center justify-between pt-sm border-t border-border-subtle gap-sm">
                        <span className={`inline-flex items-center gap-xs font-caption text-caption ${statusMeta.colorClass}`}>
                          <AppIcon name={statusMeta.icon} size={14} />
                          <span>{asset.statusLabel}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => onSelectAssetAndNavigate(asset.id, asset.targetScreen)}
                          className="px-sm py-xs rounded-xs bg-surface-raised hover:bg-surface-hover text-text-primary border border-border-subtle font-label text-label whitespace-nowrap shrink-0 transition-colors duration-state-change"
                        >
                          {asset.actionLabel}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="bg-surface border border-border-subtle rounded-md overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border-subtle bg-surface-raised/60 font-caption text-caption text-text-muted">
                    <th className="py-sm px-md font-medium">模型资产</th>
                    <th className="py-sm px-md font-medium">所属项目</th>
                    <th className="py-sm px-md font-medium">来源</th>
                    <th className="py-sm px-md font-medium">尺寸与方法</th>
                    <th className="py-sm px-md font-medium">版本</th>
                    <th className="py-sm px-md font-medium">当前状态</th>
                    <th className="py-sm px-md font-medium text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {filteredAssets.map((asset) => {
                    const statusMeta = STATUS_META[asset.status];
                    return (
                      <tr
                        key={asset.id}
                        className="hover:bg-surface-hover/50 transition-colors duration-state-change"
                      >
                        <td className="py-md px-md">
                          <div className="flex items-center gap-sm">
                            <div className="w-[40px] h-[40px] rounded-xs bg-canvas border border-border-subtle p-xs shrink-0 flex items-center justify-center">
                              <ModelImage
                                src={asset.damagedImageUrl}
                                alt={asset.displayTitle}
                                fallbackLabel={asset.id}
                                className="w-full h-full object-contain"
                              />
                            </div>
                            <span className="font-label text-label text-text-primary">
                              {asset.displayTitle}
                            </span>
                          </div>
                        </td>
                        <td className="py-md px-md font-body text-body text-text-secondary">
                          {asset.project}
                        </td>
                        <td className="py-md px-md font-caption text-caption text-info">
                          {asset.sourceType}
                        </td>
                        <td className="py-md px-md font-technical text-technical text-text-muted tabular-nums">
                          {asset.dimensionsSummary}
                        </td>
                        <td className="py-md px-md font-technical text-technical text-text-secondary tabular-nums">
                          {asset.version}
                        </td>
                        <td className="py-md px-md">
                          <span className={`inline-flex items-center gap-xs font-caption text-caption ${statusMeta.colorClass}`}>
                            <AppIcon name={statusMeta.icon} size={14} />
                            <span>{asset.statusLabel}</span>
                          </span>
                        </td>
                        <td className="py-md px-md text-right">
                          <div className="inline-flex items-center gap-xs">
                            <button
                              type="button"
                              onClick={() => onSelectAssetAndNavigate(asset.id, 's07')}
                              className="px-sm py-xs rounded-xs bg-background hover:bg-surface-hover text-text-secondary border border-border-subtle font-caption text-caption"
                            >
                              分析
                            </button>
                            <button
                              type="button"
                              onClick={() => onSelectAssetAndNavigate(asset.id, asset.targetScreen)}
                              className="px-sm py-xs rounded-xs bg-surface-raised hover:bg-surface-hover text-text-primary border border-border-subtle font-label text-label"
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
        </main>
      </div>
    </div>
  );
};

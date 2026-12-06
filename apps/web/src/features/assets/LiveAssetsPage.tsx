import { useEffect, useState } from 'react';
import type { AssetsFilterState, AssetStatus, ScreenId } from '../../types';
import { liveApi } from '../production/api';
import { canEditProjectContent } from '../../domain/projectAccess';
import type { AssetRecord, Project, Session } from '../production/types';
import { ErrorState, label, Pagination, useRefresh, useRemote } from '../production/ui';
import { AssetLibraryPage, type AssetLibraryEntry } from './AssetLibraryPage';
import { AssetPreview } from './AssetPreview';
import { currentAnalysis } from './assetLineage';

/** Translate measured server metadata for the existing library presentation. */
export function assetLibraryEntry(record: AssetRecord, projectName: string): AssetLibraryEntry {
  const analysis = currentAnalysis(record);
  const current = record.versions?.find(version => version.id === record.currentVersionId);
  const latestPlan = record.plans?.[0];
  let status: AssetStatus = 'boundary_pending';
  if (['ARCHIVED', 'ADOPTED'].includes(record.status)) status = 'archived';
  else if (['REVIEW_PENDING', 'AWAITING_REVIEW'].includes(record.status)) status = 'review_pending';
  else if (['FAILED', 'REJECTED'].includes(record.status)) status = 'rejected';
  else if (['QUEUED', 'RUNNING', 'ANALYZING', 'PLANNING', 'REPAIRING', 'CANCEL_REQUESTED'].includes(record.status)) status = 'running';
  else if (latestPlan?.draft && ['DRAFT', 'DRAFT_REQUIRES_REVIEW'].includes(latestPlan.status)) status = 'plan_pending';
  const measured = analysis?.bounds.dimensions;
  return {
    id: record.id, name: record.name, displayTitle: record.name, project: projectName,
    sourceType: record.sourceType === '真实扫描' ? '真实扫描' : '本地导入',
    version: record.currentVersionId ? record.currentVersionId.slice(0, 8) : '原始版本',
    dimensionsSummary: measured ? (current?.kind === 'CANDIDATE' ? '输入尺寸 ' : '') + measured.map(value => Number(value.toFixed(2))).join(' × ') + ' mm' : `尺寸待分析 · ${record.units} / ${record.upAxis}-Up`,
    methodName: latestPlan?.draft ? label(latestPlan.draft.strategy) : '等待方案',
    status, statusLabel: status === 'plan_pending' ? '方案待确认' : label(record.status),
    actionLabel: status === 'review_pending' ? '检查候选' : status === 'archived' ? '查看模型' : '继续工作',
    targetScreen: status === 'review_pending' ? 's10' : 's08',
  };
}

/** Data controller only: the original AssetLibraryPage owns every visual element. */
export function LiveAssetsPage({ project, session, onOpen, onImport }: {
  project: Project; session: Session; onOpen: (id: string, screen?: ScreenId) => void; onImport: () => void;
}) {
  const [filters, setFilters] = useState<AssetsFilterState>({
    searchQuery: '', projectFilter: '全部项目', sourceFilter: '全部来源', statusFilter: '全部状态', viewMode: 'grid',
  });
  const [search, setSearch] = useState(''), [page, setPage] = useState(1);
  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(filters.searchQuery.trim()); setPage(1); }, 250);
    return () => window.clearTimeout(timer);
  }, [filters.searchQuery]);
  const assets = useRemote(`${project.id}|${search}|${page}`, async () => {
    const result = await liveApi.assets(project.id, search, page, 20);
    const details = await Promise.all(result.items.map(asset => liveApi.asset(asset.id)));
    return { ...result, items: details };
  });
  useRefresh(assets.reload, !!assets.data?.items.some(asset =>
    ['ANALYZING', 'PLANNING', 'REPAIRING', 'QUEUED'].includes(asset.status)));
  const records = new Map(assets.data?.items.map(asset => [asset.id, asset]) ?? []);
  return <AssetLibraryPage
    assets={(assets.data?.items ?? []).map(asset => assetLibraryEntry(asset, project.name))}
    filters={filters} onUpdateFilters={patch => setFilters(value => ({ ...value, ...patch }))}
    onNavigate={screen => { if (screen === 's05-1') onImport(); }}
    onSelectAssetAndNavigate={onOpen}
    renderArtwork={(asset, compact) => <AssetPreview asset={records.get(asset.id)!} compact={compact} />}
    connection={{
      total: assets.data?.total ?? 0, loading: assets.loading && !assets.data,
      error: assets.error ? <ErrorState error={assets.error} retry={assets.reload} /> : undefined,
      canImport: canEditProjectContent(project, session),
      projectName: project.name,
      pagination: assets.data ? <div className="flex flex-col gap-xs"><p className="font-caption text-[12px] text-text-muted">名称搜索覆盖项目全部资产；来源与阶段筛选作用于当前页。</p><Pagination page={page} size={20} total={assets.data.total} change={setPage} /></div> : undefined,
    }}
  />;
}

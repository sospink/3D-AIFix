import { useEffect, useState } from 'react';
import { displayName } from '../../domain/displayName';
import type { AssetsFilterState, AssetStatus, ScreenId } from '../../types';
import { liveApi } from '../production/api';
import { canEditProjectContent } from '../../domain/projectAccess';
import type { AssetRecord, Project, Session } from '../production/types';
import { ErrorState, label, Pagination, useRefresh, useRemote } from '../production/ui';
import { AssetLibraryPage, type AssetLibraryEntry } from './AssetLibraryPage';
import { StageModel } from './AssetStage';
import { AssetPreview } from './AssetPreview';
import { currentAnalysis } from './assetLineage';
import type { NavigationEntry } from '../../domain/roleNavigation';
import type { Route } from '../production/types';
import { Modal } from '../production/ui';
import { assetFilterQuery } from '../../domain/assetFilters';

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
  status = record.summary?.stage ?? status;
  const measured = record.summary?.dimensionsMm ?? analysis?.bounds.dimensions;
  const method = record.summary?.latestPlan?.strategy ?? latestPlan?.draft?.strategy;
  return {
    id: record.id, name: displayName(record.name), displayTitle: displayName(record.name), project: projectName,
    sourceType: record.sourceType === '真实扫描' ? '真实扫描' : '本地导入',
    version: record.currentVersionId ? record.currentVersionId.slice(0, 8) : '原始版本',
    dimensionsSummary: measured ? (current?.kind === 'CANDIDATE' || record.summary?.previewVersionKind === 'CANDIDATE' ? '输入尺寸 ' : '') + measured.map(value => Number(value.toFixed(2))).join(' × ') + ' mm' : `尺寸待分析 · ${record.units} / ${record.upAxis}-Up`,
    methodName: method ? label(method) : '等待方案',
    status, statusLabel: status === 'plan_pending' ? '方案待确认' : label(record.status),
    actionLabel: status === 'review_pending' ? '检查候选' : status === 'archived' ? '查看模型' : '继续工作',
    targetScreen: status === 'review_pending' ? 's10' : 's08',
  };
}

/** Data controller only: the original AssetLibraryPage owns every visual element. */
export function LiveAssetsPage({ project, session, onOpen, onImport, projectLinks, onProjectRoute }: {
  projectLinks: NavigationEntry[]; onProjectRoute: (route: Route) => void;
  project: Project; session: Session; onOpen: (id: string, screen?: ScreenId) => void; onImport: () => void;
}) {
  const [tools,setTools]=useState(false);
  const [filters, setFilters] = useState<AssetsFilterState>({
    searchQuery: '', projectFilter: '全部项目', sourceFilter: '全部来源', statusFilter: '全部状态', viewMode: 'grid',
  });
  const [search, setSearch] = useState(''), [page, setPage] = useState(1);
  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(filters.searchQuery.trim()); setPage(1); }, 250);
    return () => window.clearTimeout(timer);
  }, [filters.searchQuery]);
  const pageSize = filters.viewMode === 'grid' ? 4 : 20;
  const selection = assetFilterQuery(filters);
  const assets = useRemote(`${project.id}|${search}|${selection.source}|${selection.stage}|${pageSize}|${page}`, () =>
    liveApi.assets(project.id, search, page, pageSize, selection));
  const lastPage = assets.data ? Math.max(1, Math.ceil(assets.data.total / pageSize)) : undefined;
  useEffect(() => { if (lastPage !== undefined && page > lastPage) setPage(lastPage); }, [page, lastPage]);
  useRefresh(assets.reload, !!assets.data?.items.some(asset =>
    ['ANALYZING', 'PLANNING', 'REPAIRING', 'QUEUED'].includes(asset.status)));
  const records = new Map(assets.data?.items.map(asset => [asset.id, asset]) ?? []);
  return <AssetLibraryPage
    assets={(assets.data?.items ?? []).map(asset => assetLibraryEntry(asset, displayName(project.name)))}
    filters={filters} onUpdateFilters={patch => {
      if ('viewMode' in patch || 'sourceFilter' in patch || 'statusFilter' in patch || 'projectFilter' in patch) setPage(1);
      setFilters(value => ({ ...value, ...patch }));
    }}
    onNavigate={screen => { if (screen === 's05-1') onImport(); }}
    onSelectAssetAndNavigate={onOpen}
    renderStage={asset => <StageModel key={asset.id} asset={records.get(asset.id)!} />}
    renderArtwork={(asset, compact) => <AssetPreview asset={records.get(asset.id)!} compact={compact} />}
    projectTools={<><button className="live-btn secondary" onClick={()=>setTools(true)}>项目工具</button>{tools && <Modal title="项目工具" onClose={()=>setTools(false)}><div className="project-tools-list">{projectLinks.map(link=><button key={link.id} onClick={()=>{setTools(false);onProjectRoute(link.route)}}><strong>{link.label}</strong><small>{link.description}</small></button>)}</div></Modal>}</>}
    connection={{
      total: assets.data?.total ?? 0, loading: assets.loading && !assets.data, serverFiltered: true,
      error: assets.error ? <ErrorState error={assets.error} retry={assets.reload} /> : undefined,
      canImport: canEditProjectContent(project, session),
      projectName: displayName(project.name),
      pagination: assets.data ? <Pagination page={page} size={pageSize} total={assets.data.total} change={setPage} /> : undefined,
    }}
  />;
}

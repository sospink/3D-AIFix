import { useEffect, useState } from 'react';
import { displayName } from '../../domain/displayName';
import type { ScreenId } from '../../types';
import { apiMessage, liveApi } from '../production/api';
import type { Project, Session } from '../production/types';
import type { AssetRecord } from '../production/types';
import { ErrorState, Pending, useRefresh, useRemote } from '../production/ui';
import { getPlatformStatus } from '../../shared/api/platform';
import { WorkspacePages } from './WorkspacePages';
import { canEditProjectContent } from '../../domain/projectAccess';
import { initialOverviewMode, overviewSelection } from '../../domain/workspaceOverview';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';
import { useOverviewData } from './useOverviewData';
import type { OverviewPeriod } from './overviewTypes';

/** Data controller for the single original overview route, with role-based presentation. */
export function LiveOverviewPage({ project, session, onAsset, onImport, onPage }: {
  project: Project; session: Session; onAsset: (id: string, screen?: ScreenId) => void; onImport: () => void;
  onPage: (page: 'assets' | 'tasks' | 'archives' | 'members' | 'sources' | 'resources') => void;
}) {
  const access = useDownloadAccess();
  const platform = useRemote(`${session.username}|overview-platform`, getPlatformStatus);
  useRefresh(platform.reload, true, 15000);
  const [days, setDays] = useState<OverviewPeriod>(7);
  const [selection, setSelection] = useState('');
  const scope = `${session.username}|${session.role}|${project.currentRole}|${access.cacheKey}`;
  const overview = useOverviewData(project.id, days, scope);
  const rows = overview.data?.assets ?? [];
  const selectedId = overviewSelection(selection, rows);
  const selected = rows.find(asset => asset.id === selectedId);
  const detailScope = `${scope}|${overview.data?.role ?? ''}|${project.id}`;
  const detailKey = `${detailScope}|${selectedId}|${selected?.currentVersionId}|${selected?.candidateVersionId}|${selected?.updatedAt}`;
  const [detail, setDetail] = useState<{ key: string; asset: AssetRecord } | null>(null);
  const [detailError, setDetailError] = useState<{ key: string; message: string } | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!selectedId) return;
    const request = new AbortController();
    setDetailError(null);
    liveApi.asset(selectedId, request.signal).then(asset => {
      if (!request.signal.aborted && asset.projectId === project.id) setDetail({ key: detailKey, asset });
    }).catch(error => { if (!request.signal.aborted) setDetailError({ key: detailKey, message: apiMessage(error) }); });
    return () => request.abort();
  }, [detailKey, retry, selectedId, project.id]);
  const thumbnailRows = rows.slice(0, 5);
  const thumbnailKey = `${detailScope}|${thumbnailRows.map(asset => `${asset.id}:${asset.currentVersionId}:${asset.candidateVersionId}:${asset.updatedAt}`).join('|')}`;
  const [thumbnails, setThumbnails] = useState<{ key: string; records: ReadonlyMap<string, AssetRecord> } | null>(null);
  useEffect(() => {
    const request = new AbortController();
    const ids = thumbnailRows.map(asset => asset.id);
    if (!ids.length) return () => request.abort();
    Promise.allSettled(ids.map(id => liveApi.asset(id, request.signal))).then(results => {
      if (request.signal.aborted) return;
      const records = new Map<string, AssetRecord>();
      for (const result of results) if (result.status === 'fulfilled' && result.value.projectId === project.id) records.set(result.value.id, result.value);
      setThumbnails({ key: thumbnailKey, records });
    });
    return () => request.abort();
  }, [thumbnailKey, project.id]);
  const currentRole = overview.data?.role ?? project.currentRole;
  const canImport = canEditProjectContent({ ...project, currentRole }, session);
  const focus = detail?.key === detailKey ? detail.asset : null;
  const focusError = detailError?.key === detailKey ? detailError.message : '';
  return <WorkspacePages screen="s01"
    onSelectAssetAndNavigate={id => onAsset(id)}
    onNavigate={screen => { if (screen === 's05-1' && canImport) onImport(); else if (screen === 's04') onPage('assets'); }}
    connection={{
      overview: {
        data: overview.data, mode: overview.data?.viewMode ?? initialOverviewMode(session.role, project.currentRole),
        loading: overview.loading, error: overview.error, days, onDaysChange: setDays, onRefresh: overview.reload,
        projectName: displayName(project.name), readOnly: project.status === 'ARCHIVED' || currentRole === 'VIEWER',
        canImport, onImport, selectedId, onSelect: setSelection, focus, focusLoading: !!selectedId && !focus && !focusError,
        focusError, onRetryFocus: () => setRetry(value => value + 1),
        thumbnails: thumbnails?.key === thumbnailKey ? thumbnails.records : new Map(),
        platform: platform.error ? null : platform.data,
        onAsset, onPage,
      },
    }} />;
}

export function LiveSourcesPage({ onImport, canImport = true, project, username }: { onImport: () => void; canImport?: boolean; project?: Project; username: string }) {
  return <WorkspacePages screen="s15" onNavigate={screen => { if (screen === 's05-1' && canImport) onImport(); }} onSelectAssetAndNavigate={() => {}} connection={{ canImport,
    capture: { projectId: project?.id ?? '', username, endpoint: window.location.origin + '/api/v1' } }} />;
}

export function LiveResourcesPage() {
  const resources = useRemote('resources', liveApi.resources);
  return <WorkspacePages screen="s17" onNavigate={() => {}} onSelectAssetAndNavigate={() => {}} connection={{
    resources: resources.data ?? undefined, onRefresh: resources.reload,
    feedback: resources.error ? <ErrorState error={resources.error} retry={resources.reload} /> : !resources.data ? <Pending /> : undefined,
  }} />;
}

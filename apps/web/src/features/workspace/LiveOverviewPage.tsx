import { liveApi } from '../production/api';
import type { Project, Session } from '../production/types';
import { ErrorState, Pending, useRefresh, useRemote } from '../production/ui';
import { assetLibraryEntry } from '../assets/LiveAssetsPage';
import { AssetPreview } from '../assets/AssetPreview';
import { workspaceTaskEntry } from '../jobs/LiveJobsPage';
import { WorkspacePages } from './WorkspacePages';
import { canEditProjectContent } from '../../domain/projectAccess';

/** API controller for the existing editorial overview, without a parallel UI. */
export function LiveOverviewPage({ project, session, onAsset, onImport, onPage }: {
  project: Project; session: Session; onAsset: (id: string) => void; onImport: () => void;
  onPage: (page: 'assets' | 'tasks' | 'archives' | 'members') => void;
}) {
  const overview = useRemote(project.id, async () => {
    const [page, tasks, archives] = await Promise.all([
      liveApi.assets(project.id, '', 1, 6), liveApi.jobs(project.id, '', '', 1, 6), liveApi.archives(project.id, '', 1, 4),
    ]);
    const assets = await Promise.all(page.items.map(asset => liveApi.asset(asset.id)));
    return { assets, assetTotal: page.total, tasks, archives };
  });
  useRefresh(overview.reload, true, 10000);
  const records = new Map(overview.data?.assets.map(asset => [asset.id, asset]) ?? []);
  return <WorkspacePages screen="s01"
    assets={(overview.data?.assets ?? []).map(asset => assetLibraryEntry(asset, project.name))}
    onSelectAssetAndNavigate={id => onAsset(id)}
    onNavigate={screen => {
      if (screen === 's05-1') onImport();
      else if (screen === 's04') onPage('assets');
      else if (screen === 's13') onPage('archives');
      else if (screen === 's14' || screen === 's09') onPage('tasks');
    }}
    connection={{
      canImport: canEditProjectContent(project, session),
      assetTotal: overview.data?.assetTotal ?? 0, archiveTotal: overview.data?.archives.total ?? 0,
      tasks: overview.data?.tasks.items.map(workspaceTaskEntry) ?? [],
      onTask: task => { if (task.assetId) onAsset(task.assetId); else onPage('tasks'); },
      feedback: overview.error ? <ErrorState error={overview.error} retry={overview.reload} /> : !overview.data ? <Pending /> : undefined,
      renderArtwork: entry => <AssetPreview asset={records.get(entry.id)!} compact />,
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

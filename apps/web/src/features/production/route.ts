import type { PageName, Route } from './types';
import type { AdminPanel } from '../admin/adminTypes';

const ADMIN_PANELS = new Set<AdminPanel>(['resources', 'models', 'system', 'monitoring', 'attention', 'audit']);

const PAGES = new Set<PageName>(['workspace', 'assets', 'tasks', 'archives', 'projects', 'members', 'users', 'account', 'audit', 'resources', 'sources', 'import', 'studio', 'analysis', 'harness', 'templates']);
/** A successful explicit sign-in starts at the role's overview, without prior asset scope. */
export function signInLandingRoute(): Route {
  return { page: 'workspace', projectId: '', assetId: '' };
}
export function readLiveRoute(search: string): Route {
  const params = new URLSearchParams(search);
  const page = params.get('page') as PageName | null;
  const panel = params.get('panel') as AdminPanel | null;
  const mode = page === 'harness' ? params.get('mode') : null;
  return { ...(mode === 'consult' || mode === 'admin' ? { consoleMode: mode } : {}), page: page && PAGES.has(page) ? page : 'workspace', projectId: params.get('project') ?? '', assetId: page === 'harness' && mode !== 'consult' ? '' : params.get('asset') ?? '',
    ...(page === 'workspace' && panel && ADMIN_PANELS.has(panel) ? { adminPanel: panel } : {}),
    ...(page === 'archives' && params.get('archive') ? { archiveId: params.get('archive')! } : {}),
    ...(page === 'harness' && !mode && /^[a-f0-9-]{36}$/i.test(params.get('task') ?? '') ? { taskId: params.get('task')! } : {}),
    ...(page === 'studio' && params.get('asset') && params.get('view') === 'compare' ? { studioView: 'compare' as const } : {}) };
}
export function liveRouteUrl(route: Route) {
  const params = new URLSearchParams({ page: route.page });
  if (route.projectId) params.set('project', route.projectId);
  if (route.page === 'workspace' && route.adminPanel && ADMIN_PANELS.has(route.adminPanel)) params.set('panel', route.adminPanel);
  if (route.page === 'archives' && route.archiveId) params.set('archive', route.archiveId);
  if (route.page === 'harness' && route.consoleMode && route.consoleMode !== 'shared') params.set('mode', route.consoleMode);
  if (route.page === 'harness' && route.consoleMode === 'consult' && route.assetId) params.set('asset', route.assetId);
  if (route.page === 'harness' && (!route.consoleMode || route.consoleMode === 'shared') && route.taskId) params.set('task', route.taskId);
  if (route.assetId && (route.page === 'studio' || route.page === 'analysis')) params.set('asset', route.assetId);
  if (route.page === 'studio' && route.assetId && route.studioView === 'compare') params.set('view', 'compare');
  return '/?' + params.toString();
}
export function moduleForPage(page: PageName) {
  if (page === 'assets' || page === 'import') return 'assets';
  if (page === 'tasks') return 'tasks';
  if (page === 'archives') return 'archives';
  return 'workspace';
}

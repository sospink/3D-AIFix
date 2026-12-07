import type { PageName, Route } from './types';

const PAGES = new Set<PageName>(['workspace', 'assets', 'tasks', 'archives', 'projects', 'members', 'users', 'account', 'audit', 'resources', 'sources', 'import', 'studio', 'analysis', 'harness', 'templates']);
export function readLiveRoute(search: string): Route {
  const params = new URLSearchParams(search);
  const page = params.get('page') as PageName | null;
  return { page: page && PAGES.has(page) ? page : 'workspace', projectId: params.get('project') ?? '', assetId: params.get('asset') ?? '',
    ...(page === 'archives' && params.get('archive') ? { archiveId: params.get('archive')! } : {}),
    ...(page === 'studio' && params.get('asset') && params.get('view') === 'compare' ? { studioView: 'compare' as const } : {}) };
}
export function liveRouteUrl(route: Route) {
  const params = new URLSearchParams({ page: route.page });
  if (route.projectId) params.set('project', route.projectId);
  if (route.page === 'archives' && route.archiveId) params.set('archive', route.archiveId);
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

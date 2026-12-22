import type { GlobalRole, ProjectRole, Route } from '../features/production/types';

export interface NavigationEntry {
  id: string;
  label: string;
  description: string;
  route: Route;
  disabled?: boolean;
}
export interface NavigationGroup { id: string; label: string; items: NavigationEntry[]; }
interface Context {
  role: GlobalRole;
  projectRole?: ProjectRole;
  projectId: string;
  archived: boolean;
  assetId: string;
  firstProjectId?: string;
}

/** Presentation of existing permissions, never an authorization substitute. */
export function roleNavigation(context: Context): NavigationGroup[] {
  const { role, projectId } = context;
  const admin = role === 'ADMIN';
  const item = (id: string, label: string, description: string, page: Route['page'], extra: Partial<Route> = {}): NavigationEntry => ({
    id, label, description, route: { page, projectId, assetId: '', ...extra },
  });
  const projects = item('projects', '项目列表', '查看项目、创建项目或切换协作空间', 'projects', { projectId: '' });
  const overview = item('overview', '工作概览', '进度、待办与近期动态', 'workspace');
  const scope = projectId || context.firstProjectId || '';
  const records: NavigationGroup[] = [];
  if (scope) records.push({ id: 'archives', label: '归档中心', items: [item('archives', '归档中心', '浏览项目归档成果', 'archives', { projectId: scope })] });
  records.push({ id: 'evidence', label: '存证中心', items: [
    item('evidence', '存证中心', '按交易哈希查询修复记录与链上回执', 'evidence', { projectId: '' }),
  ] });
  const auditProject = admin ? projectId : scope;
  if (scope || admin) records.push({ id: 'audit', label: '审计记录', items: [item('audit', '审计记录', auditProject ? '查看项目操作记录' : '查看平台操作记录', 'audit', { projectId: auditProject })] });
  if (admin) {
    const panel = (id: string, label: string, description: string, adminPanel: NonNullable<Route['adminPanel']>) =>
      item(id, label, description, 'workspace', { projectId: '', adminPanel });
    return [
      { id: 'platform', label: '平台总览', items: [
        item('platform-overview', '平台工作概览', '平台资源、账号与服务运行情况', 'workspace', { projectId: '' }),
        panel('monitoring', '数据监控', '查看实际采样与服务指标', 'monitoring'),
      ] },
      { id: 'projects', label: '项目列表', items: [projects] },
      ...records,
      { id: 'platform-management', label: '平台管理', items: [
        item('users', '人员与权限', '统一管理账号、项目授权与角色', 'users', { projectId: '' }),
        panel('resources', '资源统筹', '计算、存储与接入资源摘要', 'resources'),
      ] },
    ];
  }
  const catalogue = { id: 'projects', label: '项目列表', items: [projects] };
  return [{ id:'project-work', label:'工作概览', items:[overview] }, catalogue, ...records];
}

export function projectNavigation(context: Context): NavigationEntry[] {
  const {projectId,projectRole,archived}=context;
  if(!projectId || !projectRole) return [];
  const admin=context.role==='ADMIN', owner=admin||projectRole==='OWNER', editor=owner||projectRole==='EDITOR';
  const item=(id:string,label:string,description:string,page:Route['page']):NavigationEntry=>({id,label,description,route:{page,projectId,assetId:''}});
  const tasks = item('tasks', editor ? '修复任务记录' : '处理任务记录', '查看任务进度、计算结果与历史', 'tasks');
  const agent: NavigationGroup = { id: 'agent', label: 'Agent', items: [
    item('harness', '项目 Agent', '共享修复会话与资产咨询', 'harness'),
  ] };
  const people = item('people', owner ? '人员与权限' : '项目成员', owner ? '维护项目成员、角色和文件访问策略' : '查看当前项目成员与角色', 'members');
  const models = [
    tasks,
    ...(editor ? [item('templates', '方案模板', archived ? '查看历史方案模板，项目当前只读' : '维护文字目标与约束，辅助方案规划', 'templates')] : []),
  ];
  return [...models,...agent.items,people];
}

export function navigationEntryActive(entry: NavigationEntry, route: Route): boolean {
  if (entry.disabled) return false;
  if (entry.route.page === 'users' && route.page === 'members') return true;
  if (entry.route.page === 'studio' && route.page === 'analysis') return true;
  return entry.route.page === route.page &&
    (route.page !== 'workspace' || entry.route.adminPanel === route.adminPanel);
}

export function activeNavigationGroup(groups: NavigationGroup[], route: Route): string | null {
  if (route.projectId && ['assets','studio','analysis','tasks','sources','import','templates','members','harness'].includes(route.page)) return groups.find(group => group.id === 'projects')?.id ?? null;
  const page = route.page === 'import' ? 'sources' : route.page;
  const normalized: Route = { ...route, page: page as Route['page'] };
  if (route.page === 'workspace' && ['models', 'system'].includes(route.adminPanel ?? '')) {
    return groups.find(group => group.id === 'platform-management')?.id ?? null;
  }
  return groups.find(group => group.items.some(item => navigationEntryActive(item, normalized)))?.id ?? null;
}

export function navigationCommands(groups: NavigationGroup[]) {
  return groups.flatMap(group => group.items.filter(item => !item.disabled).map(item => ({ ...item, group: group.label })));
}

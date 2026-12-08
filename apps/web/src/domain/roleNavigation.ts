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
}

/** Presentation of existing permissions, never an authorization substitute. */
export function roleNavigation(context: Context): NavigationGroup[] {
  const { role, projectRole, projectId, archived } = context;
  const admin = role === 'ADMIN';
  const editor = admin || projectRole === 'OWNER' || projectRole === 'EDITOR';
  const owner = admin || projectRole === 'OWNER';
  const item = (id: string, label: string, description: string, page: Route['page'], extra: Partial<Route> = {}): NavigationEntry => ({
    id, label, description, route: { page, projectId, assetId: '', ...extra },
  });
  const projectItem = (id: string, title: string, description: string, page: Route['page'], extra: Partial<Route> = {}) => ({
    ...item(id, title, projectId ? description : '请先选择一个项目', page, extra), disabled: !projectId,
  });
  const projects = item('projects', '我的项目', '查看项目、创建项目或切换协作空间', 'projects', { projectId: '' });
  const overview = projectItem('overview', '项目概览', '当前项目的进度、待办与近期动态', 'workspace');
  const assets = projectItem('assets', '模型资产', '查看模型、来源与不可变版本', 'assets');
  const tasks = projectItem('tasks', editor ? '修复任务记录' : '处理任务记录', '查看任务进度、计算结果与历史', 'tasks');
  const archives = { id: 'archives', label: '成果归档', items: [
    projectItem('archives', '归档资产与展厅', '浏览采用成果、流程材料、存证及导出', 'archives'),
  ] };
  const people = projectItem('people', owner ? '人员与权限' : '项目成员', owner ? '维护项目成员、角色和文件访问策略' : '查看当前项目成员与角色', 'users');
  const audit = projectItem('audit', '项目审计记录', '查看项目操作与授权变更记录', 'audit');
  const models = [
    ...(editor && !archived ? [
      projectItem('sources', '采集与接入', '原厂模型文件、目录同步与接入说明', 'sources'),
    ] : []),
    assets, tasks,
    ...(editor ? [projectItem('templates', '方案模板', archived ? '查看历史方案模板，项目当前只读' : '维护文字目标与约束，辅助方案规划', 'templates')] : []),
  ];
  if (admin) {
    const panel = (id: string, label: string, description: string, adminPanel: NonNullable<Route['adminPanel']>) =>
      item(id, label, description, 'workspace', { projectId: '', adminPanel });
    return [
      { id: 'platform', label: '平台总览', items: [
        item('platform-overview', '平台工作概览', '平台资源、账号与服务运行情况', 'workspace', { projectId: '' }),
        panel('monitoring', '数据监控', '查看实际采样与服务指标', 'monitoring'),
        panel('platform-audit', '平台审计', '查看跨项目的账号和操作记录', 'audit'),
      ] },
      { id: 'project-business', label: '项目业务', items: [
        { ...projects, label: '全部项目' }, ...models, ...archives.items,
      ] },
      { id: 'platform-management', label: '平台管理', items: [
        item('users', '人员与权限', '统一管理账号、项目授权与角色', 'users', { projectId: '' }),
        panel('resources', '资源统筹', '计算、存储与接入资源摘要', 'resources'),
        projectItem('harness', 'Agent 运行台', '管理员只读诊断与工具执行轨迹', 'harness'),
      ] },
    ];
  }
  if (!projectRole || !projectId) return [{ id: 'projects', label: '项目空间', items: [projects] }];
  if (editor) return [
    { id: 'project-work', label: '项目工作', items: [overview, projects] },
    { id: 'repair', label: '模型修复', items: models },
    archives,
    { id: 'collaboration', label: owner ? '协作管理' : '协作信息', items: [people, audit] },
  ];
  return [
    { id: 'read-work', label: projectRole === 'REVIEWER' ? '评审工作台' : '资产浏览', items: [overview, assets, tasks] },
    archives,
    { id: 'collaboration', label: '项目协作', items: [projects, people, audit] },
  ];
}

export function navigationEntryActive(entry: NavigationEntry, route: Route): boolean {
  if (entry.disabled) return false;
  if (entry.route.page === 'users' && route.page === 'members') return true;
  if (entry.route.page === 'studio' && route.page === 'analysis') return true;
  return entry.route.page === route.page &&
    (route.page !== 'workspace' || entry.route.adminPanel === route.adminPanel);
}

export function activeNavigationGroup(groups: NavigationGroup[], route: Route): string | null {
  const page = ['studio', 'analysis'].includes(route.page) ? 'assets' : route.page === 'import' ? 'sources' : route.page;
  const normalized: Route = { ...route, page: page as Route['page'] };
  if (route.page === 'workspace' && ['models', 'system'].includes(route.adminPanel ?? '')) {
    return groups.find(group => group.id === 'platform-management')?.id ?? null;
  }
  return groups.find(group => group.items.some(item => navigationEntryActive(item, normalized)))?.id ?? null;
}

export function navigationCommands(groups: NavigationGroup[]) {
  return groups.flatMap(group => group.items.filter(item => !item.disabled).map(item => ({ ...item, group: group.label })));
}

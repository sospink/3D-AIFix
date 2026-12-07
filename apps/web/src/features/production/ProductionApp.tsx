import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { FolderOpen, LogOut, Settings2, ShieldCheck, Users, X } from 'lucide-react';
import { SignInDialog } from '../auth/SignInDialog';
import { HarnessConsolePage } from '../agent/HarnessConsolePage';
import { UsersPage } from '../users/UsersPage';
import { MembersPage, ProjectsPage } from '../projects/ProjectsPage';
import { DownloadPolicyNotice, DownloadPolicyProvider } from '../projects/DownloadPolicyProvider';
import { LiveAssetsPage } from '../assets/LiveAssetsPage';
import { LiveImportPage } from '../import/LiveImportPage';
import { LiveStudioPage } from '../studio/LiveStudioPage';
import { LiveJobsPage } from '../jobs/LiveJobsPage';
import { LiveArchivesPage } from '../review/LiveArchivesPage';
import { LiveArchiveShowcasePage } from '../review/LiveArchiveShowcasePage';
import { LiveOverviewPage, LiveResourcesPage, LiveSourcesPage } from '../workspace/LiveOverviewPage';
import { AccountPage, AuditPage, LiveConnection } from './SettingsPages';
import { apiMessage, liveApi } from './api';
import type { PageName, Project, Route, Session } from './types';
import { Empty, ErrorState, label, Modal, Pending, useRefresh, useRemote } from './ui';
import { liveRouteUrl, readLiveRoute } from './route';
import { TopNavBar } from '../../components/NavShell';
import { CommandPaletteModal, HelpModal } from '../../components/StudioModals';
import type { ScreenId } from '../../types';
import './production.css';
import { allowLeaving, registerLeaveGuard } from './leaveGuard';
import { canEditProjectContent, canManageProject, PROJECT_ARCHIVED_REASON, projectArchived } from '../../domain/projectAccess';
import { RepairTemplatesPage } from '../templates/RepairTemplatesPage';
import { APPLICATION_NAVIGATION, type ApplicationNavigation } from '../../app/navigationHistory';

export default function ProductionApp({ navigation, onAuthenticatedChange, onDismissLogin, initialSearch }: {
  navigation: ApplicationNavigation;
  onAuthenticatedChange: (value: boolean) => void; onDismissLogin?: () => void; initialSearch?: string;
}) {
  const [session, setSession] = useState<Session | null>(null), [sessionError, setSessionError] = useState<unknown>(null);
  useEffect(() => { if (session !== null) onAuthenticatedChange(session.authenticated); }, [session, onAuthenticatedChange]);
  const [route, setRoute] = useState<Route>(() => readLiveRoute(initialSearch ?? window.location.search));
  const [searchOpen, setSearchOpen] = useState(false);
  const leaveGuard = navigation.guard;
  const registerStudioLeaveGuard = useCallback((guard: () => boolean) => registerLeaveGuard(leaveGuard, guard), [leaveGuard]);
  const [workspaceAssets, setWorkspaceAssets] = useState<Record<string, string>>(() => route.projectId && route.assetId ? { [route.projectId]: route.assetId } : {});
  const [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [compactNav, setCompactNav] = useState(() => window.innerHeight <= 680 || window.innerWidth < 1280);
  useEffect(() => {
    const resize = () => setCompactNav(window.innerHeight <= 680 || window.innerWidth < 1280);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const refreshSession = async () => {
    try { const value = await liveApi.session(); setSession(value); setSessionError(null); }
    catch (error) { setSessionError(error); }
  };
  useEffect(() => { void refreshSession(); }, []);
  useEffect(() => {
    const expired = () => { setSession({ authenticated: false, username: '', displayName: '', role: 'MEMBER' }); setNotice('登录已失效，请重新登录。'); };
    const restored = () => setRoute(readLiveRoute(window.location.search));
    const keydown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { if (!session?.authenticated) return; event.preventDefault(); setSearchOpen(value => !value); }
      if (event.key === 'Escape') { setSearchOpen(false); setHelpOpen(false); }
    };
    window.addEventListener('aifix:session-expired', expired); window.addEventListener('popstate', restored); window.addEventListener(APPLICATION_NAVIGATION, restored); window.addEventListener('keydown', keydown);
    return () => { window.removeEventListener('aifix:session-expired', expired); window.removeEventListener('popstate', restored); window.removeEventListener(APPLICATION_NAVIGATION, restored); window.removeEventListener('keydown', keydown); };
  }, [session?.authenticated]);
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), 7000); return () => window.clearTimeout(timer); }, [notice]);
  useRefresh(() => { void refreshSession(); }, !!session?.authenticated, 30000);
  const projects = useRemote(session?.authenticated ? `${session.username}|${session.role}` : '', () => session?.authenticated ? liveApi.projects() : Promise.resolve([]));
  useRefresh(projects.reload, !!session?.authenticated, 20000);
  const currentProject = projects.data?.find(project => project.id === route.projectId) ?? (!route.projectId ? projects.data?.[0] : undefined);
  const navigate = (page: PageName, projectId = currentProject?.id ?? '', assetId = '', studioView?: 'compare', archiveId?: string) => {
    const next = { page, projectId, assetId, ...(studioView ? { studioView } : {}), ...(archiveId ? { archiveId } : {}) };
    if (liveRouteUrl(next) === liveRouteUrl(route)) { setSearchOpen(false); return; }
    if (!allowLeaving(leaveGuard)) return;
    if ((page === 'studio' || page === 'analysis') && assetId) setWorkspaceAssets(previous => ({ ...previous, [projectId]: assetId }));
    navigation.push(liveRouteUrl(next)); setRoute(next); setSearchOpen(false);
  };
  const selectProject = (project: Project) => { navigate('workspace', project.id); };
  const onAsset = (id: string, screen?: ScreenId) => navigate(screen === 's07' ? 'analysis' : 'studio', currentProject?.id, id, screen === 's10' ? 'compare' : undefined);
  const logout = async () => {
    if (busy || !allowLeaving(leaveGuard)) return; setBusy(true);
    try { await liveApi.logout(); setSession({ authenticated: false, username: '', displayName: '', role: 'MEMBER' }); }
    catch (error) { setNotice(apiMessage(error)); } finally { setBusy(false); }
  };
  const goHome = () => {
    if (!allowLeaving(leaveGuard)) return;
    navigation.push('/');
  };
  const notify = (text: string) => setNotice(text);
  if (!session && !onDismissLogin) return <div className="live-app"><main className="grid min-h-dvh place-items-center">
    {sessionError ? <ErrorState error={sessionError} retry={() => { setSessionError(null); void refreshSession(); }} /> : <Pending label="正在恢复工作区会话" />}
  </main></div>;
  if (!session) return <div className="live-app kin-auth-overlay"><Modal title="登录 RE:FORM" onClose={onDismissLogin ?? goHome}>
    {sessionError ? <ErrorState error={sessionError} retry={() => { setSessionError(null); void refreshSession(); }} /> : <Pending label="正在确认登录会话" />}
  </Modal></div>;
  if (!session.authenticated) return <MotionConfig reducedMotion="user">
    <div className="live-app kin-auth-overlay"><SignInDialog message={notice} onClose={onDismissLogin ?? goHome} onSignedIn={async () => {
      const value = await liveApi.session();
      if (!value.authenticated) throw new Error('会话未建立，请重试登录。');
      setSessionError(null); setSession(value); setNotice('');
    }} /></div>
  </MotionConfig>;
  const openImport = () => currentProject ? navigate('import') : navigate('projects');
  const canImport = !!currentProject && canEditProjectContent(currentProject, session);
  const workspaceAsset = route.assetId || workspaceAssets[currentProject?.id ?? ''] || '';
  const screenPages: Partial<Record<ScreenId, PageName>> = { s01: 'workspace', s02: 'projects', s04: 'assets', 's05-1': 'import', s08: workspaceAsset ? 'studio' : 'workspace', s14: 'tasks', s13: 'archives', s15: 'sources', s17: 'resources' };
  const currentScreen: ScreenId = route.page === 'assets' ? 's04' : route.page === 'import' ? 's05-1' : route.page === 'tasks' ? 's14' : route.page === 'archives' ? 's13' : route.page === 'projects' ? 's02' : route.page === 'sources' ? 's15' : route.page === 'resources' ? 's17' : route.page === 'analysis' ? 's07' : route.page === 'studio' ? 's08' : 's01';
  return <MotionConfig reducedMotion="user"><DownloadPolicyProvider projectId={currentProject?.id ?? ''} username={session.username} globalRole={session.role} projectRole={currentProject?.currentRole}><div className="live-app">
    <TopNavBar currentScreen={currentScreen} compact={compactNav} onOpenHome={goHome}
      currentProject={currentProject ? `${currentProject.name.replaceAll('验收', '').trim()}${projectArchived(currentProject) ? ' · 已归档' : ''}` : '选择项目'} currentProjectId={currentProject?.id}
      projectItems={currentProject ? [{ id: 'templates', label: '方案模板', onSelect: () => navigate('templates') }] : []}
      projects={(projects.data ?? []).map(project => ({ ...project, name: project.name.replaceAll('验收', '').trim() }))} onSelectProject={() => {}} onSelectProjectId={id => { const project = projects.data?.find(value => value.id === id); if (project) selectProject(project); }}
      onNavigate={screen => navigate(screenPages[screen] ?? 'workspace', currentProject?.id, screen === 's08' ? workspaceAsset : '')}
      hrefForScreen={screen => liveRouteUrl({ page: screenPages[screen] ?? 'workspace', projectId: currentProject?.id ?? '', assetId: screen === 's08' ? workspaceAsset : '' })}
      onOpenCommandPalette={() => setSearchOpen(true)} onOpenHelp={() => setHelpOpen(true)}
      userBadge={{ initial: (session.displayName || session.username).slice(0, 1).toUpperCase(), name: session.displayName || session.username, role: label(session.role) }}
      connection={<LiveConnection />} environmentNote="团队工作区 · 权限由服务端判定"
      canImport={canImport}
      accountItems={[
        { id: 'home', label: '产品首页', onSelect: goHome },
        { id: 'account', label: '账号与安全', icon: <Settings2 size={14} />, onSelect: () => navigate('account') },
        { id: 'projects', label: '项目与团队空间', icon: <FolderOpen size={14} />, onSelect: () => navigate('projects') },
        ...(currentProject ? [
          { id: 'members', label: '项目成员', icon: <Users size={14} />, onSelect: () => navigate('members') },
          { id: 'audit', label: '审计记录', icon: <FileIcon />, onSelect: () => navigate('audit') },
          { id: 'templates', label: '方案模板', icon: <FileIcon />, onSelect: () => navigate('templates') },
        ] : []),
        ...(session.role === 'ADMIN' ? [
          { id: 'users', label: '团队用户管理', icon: <ShieldCheck size={14} />, onSelect: () => navigate('users') },
          { id: 'harness', label: 'Agent 运行台', icon: <Settings2 size={14} />, onSelect: () => navigate('harness') },
        ] : []),
        { id: 'resources', label: '资源与 AI 配置', icon: <Settings2 size={14} />, onSelect: () => navigate('resources') },
        { id: 'sources', label: '采集与接入', icon: <FileIcon />, onSelect: () => navigate('sources') },
        { id: 'help', label: '三维相机与操作帮助', onSelect: () => setHelpOpen(true) },
        { id: 'logout', label: busy ? '正在退出' : '退出登录', icon: <LogOut size={14} />, disabled: busy, onSelect: () => { void logout(); } },
      ]}
    />
    <main className="live-main" id="main-content">
      <DownloadPolicyNotice />
      {currentProject && projectArchived(currentProject) && !['projects', 'users', 'account', 'resources'].includes(route.page) && <div role="status" className="shrink-0 px-4 py-2 border-b border-border-subtle bg-surface flex flex-wrap items-center justify-between gap-2"><span className="text-[12px] text-text-secondary">{PROJECT_ARCHIVED_REASON}</span>{canManageProject(currentProject, session) && <button type="button" className="text-[12px] text-primary hover:underline" onClick={() => navigate('projects')}>项目管理 / 恢复</button>}</div>}
      <motion.div key={`${route.page}|${currentProject?.id ?? ''}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: .18 }} className="flex flex-1 min-h-0 flex-col overflow-hidden">
      {projects.error ? <ErrorState error={projects.error} retry={projects.reload} /> : projects.loading && !projects.data ? <Pending label="正在读取授权项目" /> : route.page === 'projects' ? <ProjectsPage projects={projects.data ?? []} session={session} onSelect={selectProject} reload={projects.reload} notify={notify} /> :
        route.page === 'users' ? <UsersPage session={session} notify={notify} /> :
        route.page === 'account' ? <AccountPage session={session} onPasswordChanged={() => { setSession({ authenticated: false, username: '', displayName: '', role: 'MEMBER' }); notify('密码已更新，请使用新密码登录'); }} /> :
        route.page === 'resources' ? <LiveResourcesPage /> :
        route.page === 'sources' ? <LiveSourcesPage onImport={openImport} canImport={canImport} project={currentProject} username={session.username} /> :
        !currentProject ? <Empty title={route.projectId ? '项目不存在或无访问权限' : '创建首个项目'} action={<button className="live-btn" onClick={() => navigate('projects', '')}>查看项目列表<ArrowIcon /></button>}>{route.projectId ? '该项目可能已移除，或当前账号尚未获得授权。' : '创建项目后，上传残缺模型并开始实际分析与修复。'}</Empty> :
        route.page === 'members' ? <MembersPage project={currentProject} session={session} notify={notify} registerLeaveGuard={registerStudioLeaveGuard} /> :
        route.page === 'templates' ? <RepairTemplatesPage key={currentProject.id} project={currentProject} session={session} notify={notify} registerLeaveGuard={registerStudioLeaveGuard} /> :
        route.page === 'audit' ? <AuditPage project={currentProject} /> :
        route.page === 'harness' ? <HarnessConsolePage key={currentProject.id} project={currentProject} session={session} onBack={() => navigate(workspaceAsset ? 'studio' : 'workspace', currentProject.id, workspaceAsset)} /> :
        route.page === 'assets' ? <LiveAssetsPage key={currentProject.id} project={currentProject} session={session} onOpen={onAsset} onImport={openImport} /> :
        route.page === 'import' ? (canImport ? <LiveImportPage key={currentProject.id} project={currentProject} username={session.username} canUpload={canImport} onCreated={onAsset} onBack={() => navigate('assets')} /> : <Empty title={projectArchived(currentProject) ? '项目已归档，不能导入' : '当前角色没有导入权限'}>{projectArchived(currentProject) ? PROJECT_ARCHIVED_REASON : '请联系项目所有者添加操作员权限。'}</Empty>) :
        (route.page === 'studio' || route.page === 'analysis') && route.assetId ? <LiveStudioPage key={route.assetId}
          assetId={route.assetId} project={currentProject} session={session} notify={notify}
          registerLeaveGuard={registerStudioLeaveGuard} onBack={() => navigate('assets')} onArchives={() => navigate('archives')}
          onSelectAsset={onAsset} onImport={openImport} onOpenConsole={session.role === 'ADMIN' ? () => navigate('harness') : undefined}
          initialAnalysisOpen={route.page === 'analysis'} initialCompareOpen={route.studioView === 'compare'}
          onExitAnalysis={() => navigate('studio', currentProject.id, route.assetId)} /> :
        route.page === 'tasks' ? <LiveJobsPage key={currentProject.id} project={currentProject} session={session} onAsset={onAsset} notify={notify} /> :
        route.page === 'archives' && route.archiveId ? <LiveArchiveShowcasePage key={`${currentProject.id}|${route.archiveId}`} project={currentProject} archiveId={route.archiveId} onBack={() => navigate('archives')} onAsset={onAsset} /> :
        route.page === 'archives' ? <LiveArchivesPage key={currentProject.id} project={currentProject} onAsset={onAsset} onShowcase={id => navigate('archives', currentProject.id, '', undefined, id)} /> :
        <LiveOverviewPage key={currentProject.id} project={currentProject} session={session} onAsset={onAsset} onImport={openImport} onPage={navigate} />}
      </motion.div>
    </main>
    {searchOpen && <SearchDialog project={currentProject} projects={projects.data ?? []} onClose={() => setSearchOpen(false)} onProject={selectProject} onAsset={onAsset} onPage={page => navigate(page)} />}
    {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
    <AnimatePresence>{notice && <motion.div className="live-toast" role="status" initial={{ opacity: 0, y: 8, x: '-50%' }} animate={{ opacity: 1, y: 0, x: '-50%' }} exit={{ opacity: 0, y: 8, x: '-50%' }}>{notice}<button className="live-icon" style={{ width: 22, height: 22 }} aria-label="关闭通知" onClick={() => setNotice('')}><X size={14} /></button></motion.div>}</AnimatePresence>
  </div></DownloadPolicyProvider></MotionConfig>;
}
function FileIcon() { return <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M5 2.5h7l3 3v12H5zM8 9h4M8 12h4" /></svg>; }
function ArrowIcon() { return <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 10h13m-5-5 5 5-5 5" /></svg>; }
function SearchDialog({ project, projects, onClose, onProject, onAsset, onPage }: { project?: Project; projects: Project[]; onClose: () => void; onProject: (project: Project) => void; onAsset: (id: string) => void; onPage: (page: PageName) => void }) {
  const [query, setQuery] = useState(''), [search, setSearch] = useState('');
  useEffect(() => { const timer = window.setTimeout(() => setSearch(query.trim()), 250); return () => window.clearTimeout(timer); }, [query]);
  const results = useRemote(`${project?.id}|${search}`, () => project && search ? liveApi.assets(project.id, search, 1, 8) : Promise.resolve({ items: [], total: 0, page: 1, size: 8 }));
  const pageActions: [ScreenId, string, string][] = [['s01', '工作概览', '继续工作与待办'], ['s04', '资产库', '浏览授权模型'], ['s05-1', '导入模型', '四步导入向导'], ['s14', '修复任务', '查看真实执行状态'], ['s13', '归档', '查看采用结果与流程记录']];
  const navigateScreen = (screen: ScreenId) => {
    const page = screen === 's04' ? 'assets' : screen === 's05-1' ? 'import' : screen === 's14' ? 'tasks' : screen === 's13' ? 'archives' : 'workspace';
    onPage(page);
  };
  return <CommandPaletteModal assets={[]} onClose={onClose} onNavigate={navigateScreen} onSelectAssetAndNavigate={id => onAsset(id)}
    onSearch={setQuery} searchStatus={results.error ? apiMessage(results.error) : search && results.loading ? '正在搜索当前项目模型…' : undefined}
    actions={[
      ...pageActions.map(([screen, text, hint]) => ({ label: text, hint, action: () => navigateScreen(screen) })),
      ...projects.filter(value => !search || value.name.toLowerCase().includes(search.toLowerCase())).slice(0, 6).map(value => ({ label: value.name, hint: '项目 · ' + label(value.currentRole), action: () => onProject(value) })),
      ...(results.data?.items ?? []).map(value => ({ label: value.name, hint: '模型 · ' + value.id.slice(0, 8), action: () => onAsset(value.id) })),
    ]} />;
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { displayName } from '../../domain/displayName';
import { ApiClientError, isServiceUnavailable } from '../../shared/api/client';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AlertCircle, ArrowLeft, Cable, CheckCircle2, Info, LogOut, Settings2, X } from 'lucide-react';
import { SignInDialog } from '../auth/SignInDialog';
import { HarnessConsolePage } from '../agent/HarnessConsolePage';
import { UsersPage } from '../users/UsersPage';
import { ProjectsPage } from '../projects/ProjectsPage';
import { DownloadPolicyNotice, DownloadPolicyProvider, ProjectServiceBoundary } from '../projects/DownloadPolicyProvider';
import { LiveAssetsPage } from '../assets/LiveAssetsPage';
import { LiveImportPage } from '../import/LiveImportPage';
import { LiveStudioPage } from '../studio/LiveStudioPage';
import { LiveJobsPage } from '../jobs/LiveJobsPage';
import { LiveArchivesPage } from '../review/LiveArchivesPage';
import { EvidenceCenterPage } from '../evidence/EvidenceCenterPage';
import { LiveArchiveShowcasePage } from '../review/LiveArchiveShowcasePage';
import { LiveOverviewPage, LiveResourcesPage, LiveSourcesPage } from '../workspace/LiveOverviewPage';
import { AccountPage, AuditPage, LiveConnection } from './SettingsPages';
import { PlatformStatusProvider } from '../platform/PlatformStatusProvider';
import { apiMessage, liveApi } from './api';
import type { PageName, Project, Route, Session } from './types';
import { Empty, ErrorState, label, Modal, Pagination, Pending, useRefresh, useRemote } from './ui';
import { liveRouteUrl, readLiveRoute, signInLandingRoute } from './route';
import { TopNavBar } from '../../components/NavShell';
import { CommandPaletteModal, HelpModal } from '../../components/StudioModals';
import type { ScreenId } from '../../types';
import './production.css';
import { afterLeaveApproval, registerLeaveGuard } from './leaveGuard';
import { canEditProjectContent, canManageProject, PROJECT_ARCHIVED_REASON, projectArchived } from '../../domain/projectAccess';
import { RepairTemplatesPage } from '../templates/RepairTemplatesPage';
import { APPLICATION_NAVIGATION, type ApplicationNavigation } from '../../app/navigationHistory';
import { LiveAdminOverviewPage } from '../admin/AdminOverviewPage';
import type { AdminPanel } from '../admin/adminTypes';
import { roleNavigation, projectNavigation, navigationCommands, type NavigationGroup } from '../../domain/roleNavigation';

export default function ProductionApp({ navigation, onAuthenticatedChange, onDismissLogin, initialSearch }: {
  navigation: ApplicationNavigation;
  onAuthenticatedChange: (value: boolean) => void; onDismissLogin?: () => void; initialSearch?: string;
}) {
  const [session, setSession] = useState<Session | null>(null), [sessionError, setSessionError] = useState<unknown>(null);
  useEffect(() => { if (session !== null) onAuthenticatedChange(session.authenticated); }, [session, onAuthenticatedChange]);
  const [route, setRoute] = useState<Route>(() => readLiveRoute(initialSearch ?? window.location.search));
  const [searchOpen, setSearchOpen] = useState(false);
  const leaveGuard = navigation.guard;
  const pendingLeave = useRef<(() => void) | null>(null);
  const [leaveDialog, setLeaveDialog] = useState(false);
  useEffect(() => {
    leaveGuard.ask = (resume) => {
      if (pendingLeave.current) return;
      pendingLeave.current = resume;
      setLeaveDialog(true);
    };
    return () => { delete leaveGuard.ask; pendingLeave.current = null; };
  }, [leaveGuard]);
  const finishLeave = (discard: boolean) => {
    const resume = pendingLeave.current;
    pendingLeave.current = null;
    setLeaveDialog(false);
    if (discard) resume?.();
  };
  const guardNavigation = (go: () => void) => afterLeaveApproval(leaveGuard, go);
  const registerStudioLeaveGuard = useCallback((guard: () => boolean) => registerLeaveGuard(leaveGuard, guard), [leaveGuard]);
  const [workspaceAssets, setWorkspaceAssets] = useState<Record<string, string>>(() => route.projectId && route.assetId ? { [route.projectId]: route.assetId } : {});
  const [notice, setNotice] = useState(''), [noticePaused, setNoticePaused] = useState(false), [busy, setBusy] = useState(false);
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
    const expired = () => { pendingLeave.current = null; setLeaveDialog(false); setSession({ authenticated: false, username: '', displayName: '', role: 'MEMBER' }); setNotice('登录已失效，请重新登录。'); };
    const restored = () => setRoute(readLiveRoute(window.location.search));
    const keydown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { if (!session?.authenticated) return; event.preventDefault(); setSearchOpen(value => !value); }
      if (event.key === 'Escape') { setSearchOpen(false); setHelpOpen(false); }
    };
    window.addEventListener('aifix:session-expired', expired); window.addEventListener('popstate', restored); window.addEventListener(APPLICATION_NAVIGATION, restored); window.addEventListener('keydown', keydown);
    return () => { window.removeEventListener('aifix:session-expired', expired); window.removeEventListener('popstate', restored); window.removeEventListener(APPLICATION_NAVIGATION, restored); window.removeEventListener('keydown', keydown); };
  }, [session?.authenticated]);
  useEffect(() => { if (!notice || noticePaused) return; const timer = window.setTimeout(() => setNotice(''), 7000); return () => window.clearTimeout(timer); }, [notice, noticePaused]);
  useRefresh(() => { void refreshSession(); }, !!session?.authenticated, 30000);
  const projectContext = useRemote(`${session?.username}|${session?.role}|${route.projectId}`, async () => {
    if (!session?.authenticated) return { project: undefined };
    if (!route.projectId) return { project: (await liveApi.projectPage('', 'ALL', 1, 1)).items[0] };
    try { return { project: await liveApi.projectById(route.projectId) }; }
    catch (error) {
      if (error instanceof ApiClientError && [403, 404].includes(error.status)) return { project: undefined };
      throw error;
    }
  });
  useRefresh(projectContext.reload, !!session?.authenticated, 20000);
  const currentProject = route.projectId || (route.page === 'workspace' && session?.role !== 'ADMIN') ? projectContext.data?.project : undefined;
  const navigate = (page: PageName, projectId = currentProject?.id ?? '', assetId = '', studioView?: 'compare', archiveId?: string, taskId?: string, consoleMode?: Route['consoleMode']) => {
    const next = { page, projectId, assetId, ...(consoleMode ? { consoleMode } : {}), ...(studioView ? { studioView } : {}), ...(archiveId ? { archiveId } : {}), ...(taskId ? { taskId } : {}) };
    if (liveRouteUrl(next) === liveRouteUrl(route)) { setSearchOpen(false); return; }
    guardNavigation(() => {
      if ((page === 'studio' || page === 'analysis') && assetId) setWorkspaceAssets(previous => ({ ...previous, [projectId]: assetId }));
      let agentReturnAsset = '';
      if (page === 'harness' && currentProject?.id === projectId) {
        if (route.page === 'studio' || route.page === 'analysis') agentReturnAsset = route.assetId;
        else if (route.page === 'harness') agentReturnAsset = window.history.state?.agentReturnAsset ?? '';
      }
      const nextState: Record<string, string> = {};
      if (agentReturnAsset) nextState.agentReturnAsset = agentReturnAsset;
      if (page === 'evidence') {
        const originProject = route.projectId || currentProject?.id || (typeof window.history.state?.evidenceReturnProject === 'string' ? window.history.state.evidenceReturnProject : '');
        if (originProject) nextState.evidenceReturnProject = originProject;
      }
      navigation.push(liveRouteUrl(next), nextState);
      setRoute(next);
      setSearchOpen(false);
    });
  };
  const openExhibit = (id: string, editing: boolean) => {
    if (!currentProject) return;
    const studio = (route.page === 'studio' || route.page === 'analysis') && !!route.assetId;
    const next: Route = {
      page: studio ? 'studio' : 'archives', projectId: currentProject.id,
      assetId: studio ? route.assetId : '', archiveId: id, ...(editing ? { exhibitEdit: true } : {}),
    };
    if (liveRouteUrl(next) === liveRouteUrl(route)) return;
    guardNavigation(() => { navigation.push(liveRouteUrl(next)); setRoute(next); });
  };
  const selectProject = (project: Project) => { navigate('assets', project.id); };
  const openAdminPanel = (adminPanel?: AdminPanel) => {
    const next: Route = { page: 'workspace', projectId: '', assetId: '', ...(adminPanel ? { adminPanel } : {}) };
    if (liveRouteUrl(next) === liveRouteUrl(route)) return;
    guardNavigation(() => { navigation.push(liveRouteUrl(next)); setRoute(next); setSearchOpen(false); });
  };
  const onAsset = (id: string, screen?: ScreenId) => navigate(screen === 's07' ? 'analysis' : 'studio', currentProject?.id, id, screen === 's10' ? 'compare' : undefined);
  const logout = () => guardNavigation(async () => {
    if (busy) return;
    setBusy(true);
    try { await liveApi.logout(); setSession({ authenticated: false, username: '', displayName: '', role: 'MEMBER' }); }
    catch (error) { setNotice(apiMessage(error)); } finally { setBusy(false); }
  });
  const goHome = () => guardNavigation(() => navigation.push('/'));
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
      const landing = signInLandingRoute();
      navigation.push(liveRouteUrl(landing));
      setRoute(landing); setWorkspaceAssets({}); setSearchOpen(false); setHelpOpen(false);
      setSessionError(null); setSession(value); setNotice('');
    }} /></div>
  </MotionConfig>;
  const openImport = () => currentProject ? navigate('import') : navigate('projects');
  const canImport = !!currentProject && canEditProjectContent(currentProject, session);
  const workspaceAsset = route.assetId || workspaceAssets[currentProject?.id ?? ''] || '';
  const navContext = {
    role: session.role, projectRole: route.projectId ? currentProject?.currentRole : undefined, projectId: route.projectId && currentProject ? currentProject.id : '',
    archived: !!currentProject && projectArchived(currentProject), assetId: workspaceAsset, firstProjectId: projectContext.data?.project?.id,
  };
  const navGroups = roleNavigation(navContext);
  const projectLinks = projectNavigation(navContext);
  const navigateFromMenu = (target: Route) => {
    if (target.adminPanel) openAdminPanel(target.adminPanel);
    else navigate(target.page, target.projectId, target.assetId, target.studioView, target.archiveId);
  };
  const platformMode = route.page === 'evidence' || (session.role === 'ADMIN' && ['workspace', 'users', 'account'].includes(route.page));
  const evidenceReturnProject = typeof window.history.state?.evidenceReturnProject === 'string' ? window.history.state.evidenceReturnProject : '';
  const evidenceReturnTx = typeof window.history.state?.evidenceReturnTx === 'string' ? window.history.state.evidenceReturnTx : '';
  const fromEvidence = route.page === 'archives' && !!route.archiveId && typeof window.history.state?.fromEvidence === 'string' && window.history.state.fromEvidence === '1';
  const overview = () => navigate('workspace', session.role === 'ADMIN' ? '' : (currentProject?.id || evidenceReturnProject));
  const agentReturnAsset = typeof window.history.state?.agentReturnAsset === 'string' ? window.history.state.agentReturnAsset : '';
  const overviewPages: PageName[] = ['projects', 'assets', 'evidence', 'members', 'users', 'account', 'resources', 'sources', 'templates', 'audit'];
  const pageBack = (route.projectId && ['sources','templates','members','audit'].includes(route.page)) || (route.page==='archives' && !route.archiveId) || (route.page === 'studio' && !route.archiveId) || (route.page === 'import' && !canImport)
    ? { label: '返回资产库', go: () => navigate('assets') }
    : overviewPages.includes(route.page) || (route.page === 'archives' && !route.archiveId)
      ? { label: '返回工作概览', go: overview } : undefined;
  return <MotionConfig reducedMotion="user"><PlatformStatusProvider key={session.username}><DownloadPolicyProvider projectId={currentProject?.id ?? ''} username={session.username} globalRole={session.role} projectRole={currentProject?.currentRole}><div className="live-app">
    <TopNavBar key={session.username}
      compact={compactNav} onOpenHome={goHome} groups={navGroups} route={route} onNavigateRoute={navigateFromMenu}
      currentProject={currentProject ? `${displayName(currentProject.name)}${projectArchived(currentProject) ? ' · 已归档' : ''}` : '选择项目'} currentProjectId={currentProject?.id}
      loadProjects={(query, page, size) => liveApi.projectPage(query, 'ALL', page, size)}
      onSelectProjectId={id => navigate('assets', id)}
      onOpenCommandPalette={() => setSearchOpen(true)}
      userBadge={{ initial: (session.displayName || session.username).slice(0, 1).toUpperCase(), name: session.displayName || session.username, role: session.role === 'ADMIN' ? '平台管理员' : label(currentProject?.currentRole) }}
      connection={<LiveConnection />} environmentNote={session.role === 'ADMIN' ? '平台级管理 · 可切换项目开展业务' : `${label(currentProject?.currentRole)} · 当前项目范围`}
      accountItems={[
        { id: 'account', label: '账号与安全', icon: <Settings2 size={14} />, onSelect: () => navigate('account') },
        { id: 'help', label: '三维相机与操作帮助', onSelect: () => setHelpOpen(true) },
        ...(canImport && currentProject ? [{ id: 'sources', label: '采集与接入', icon: <Cable size={14} />, onSelect: () => navigate('sources', currentProject.id) }] : []),
        { id: 'logout', label: busy ? '正在退出' : '退出登录', icon: <LogOut size={14} />, disabled: busy, onSelect: () => { void logout(); } },
      ]}
    />
    <main className="live-main" id="main-content">
      {pageBack && <button className="live-page-back" type="button" onClick={pageBack.go}><ArrowLeft size={15}/>{pageBack.label}</button>}
      <ProjectServiceBoundary enabled={!platformMode} error={sessionError ?? projectContext.error} retry={async () => {
        await Promise.all([refreshSession(), projectContext.reload()]);
      }}>
      {!platformMode && <DownloadPolicyNotice />}
      {!platformMode && currentProject && projectArchived(currentProject) && !['projects', 'users', 'account', 'resources'].includes(route.page) && <div role="status" className="shrink-0 px-4 py-2 border-b border-border-subtle bg-surface flex flex-wrap items-center justify-between gap-2"><span className="text-[12px] text-text-secondary">{PROJECT_ARCHIVED_REASON}</span>{canManageProject(currentProject, session) && <button type="button" className="text-[12px] text-primary hover:underline" onClick={() => navigate('projects')}>项目管理 / 恢复</button>}</div>}
      <motion.div key={`${route.page}|${currentProject?.id ?? ''}|${route.archiveId ?? ''}|${route.studioView ?? ''}`} initial={['studio', 'analysis', 'harness'].includes(route.page) || !!route.archiveId ? { opacity: 0 } : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .18, ease: [.23, 1, .32, 1] }} className="flex flex-1 min-h-0 flex-col overflow-hidden">
      {session.role === 'ADMIN' && route.page === 'workspace' ? <LiveAdminOverviewPage key={session.username} username={session.username} panel={route.adminPanel} openPanel={openAdminPanel} onUsers={() => navigate('users', '')} /> :
        route.page === 'evidence' ? <EvidenceCenterPage key={`${session.username}|${session.role}`} onArchive={(project, archive, txHash) => {
          const next: Route = { page: 'archives', projectId: project, assetId: '', archiveId: archive };
          guardNavigation(() => {
            navigation.push(liveRouteUrl(next), {
              fromEvidence: '1',
              ...(txHash ? { evidenceReturnTx: txHash } : {}),
              ...(evidenceReturnProject ? { evidenceReturnProject } : {}),
            });
            setRoute(next);
          });
        }} /> :
        projectContext.error && (!projectContext.data || !isServiceUnavailable(projectContext.error)) ? <ErrorState error={projectContext.error} retry={projectContext.reload} /> : !projectContext.data ? <Pending label="正在读取授权项目" /> : route.page === 'projects' ? <ProjectsPage session={session} onSelect={selectProject} reload={projectContext.reload} notify={notify} /> :
        (route.page === 'users' || route.page === 'members') ? <UsersPage key={`${session.username}|${route.page}|${route.projectId}`} session={session} initialProject={route.page === 'members' || session.role !== 'ADMIN' ? projectContext.data.project : undefined} notify={notify} registerLeaveGuard={registerStudioLeaveGuard} guardProjectChange={guardNavigation} /> :
        route.page === 'account' ? <AccountPage session={session} onPasswordChanged={() => { setSession({ authenticated: false, username: '', displayName: '', role: 'MEMBER' }); notify('密码已更新，请使用新密码登录'); }} /> :
        route.page === 'resources' ? <LiveResourcesPage /> :
        route.page === 'sources' ? <LiveSourcesPage onImport={openImport} canImport={canImport} project={currentProject} username={session.username} /> :
        route.page === 'audit' && !route.projectId && session.role === 'ADMIN' ? <AuditPage /> :
        !currentProject ? <Empty title={route.projectId ? '项目不存在或无访问权限' : '创建首个项目'} action={<button className="live-btn" onClick={() => navigate('projects', '')}>查看项目列表<ArrowIcon /></button>}>{route.projectId ? '该项目可能已移除，或当前账号尚未获得授权。' : '创建项目后，上传残缺模型并开始实际分析与修复。'}</Empty> :
        route.page === 'templates' ? <RepairTemplatesPage key={currentProject.id} project={currentProject} session={session} notify={notify} registerLeaveGuard={registerStudioLeaveGuard} /> :
        route.page === 'audit' ? <AuditPage key={currentProject.id} project={currentProject} /> :
        route.page === 'harness' ? <HarnessConsolePage key={currentProject.id} project={currentProject} session={session} taskId={route.taskId}
          mode={route.consoleMode ?? 'shared'} assetId={route.assetId} onScope={(mode, asset) => navigate('harness', currentProject.id, asset, undefined, undefined, undefined, mode)} backLabel={agentReturnAsset ? '返回模型工作台' : '返回资产库'} onBack={() => agentReturnAsset ? navigate('studio', currentProject.id, agentReturnAsset) : navigate('assets',currentProject.id)} /> :
        route.page === 'assets' ? <LiveAssetsPage key={currentProject.id} project={currentProject} session={session} projectLinks={projectLinks} onProjectRoute={navigateFromMenu} onOpen={onAsset} onImport={openImport} /> :
        route.page === 'import' ? (canImport ? <LiveImportPage key={currentProject.id} project={currentProject} username={session.username} canUpload={canImport} onCreated={onAsset} onBack={() => navigate('assets')} /> : <Empty title={projectArchived(currentProject) ? '项目已归档，不能导入' : '当前角色没有导入权限'}>{projectArchived(currentProject) ? PROJECT_ARCHIVED_REASON : '请联系项目所有者添加操作员权限。'}</Empty>) :
        (route.page === 'archives' || route.page === 'studio') && route.archiveId ? <LiveArchiveShowcasePage
          key={`${currentProject.id}|${route.archiveId}`} project={currentProject} archiveId={route.archiveId}
          studioAssetId={route.page === 'studio' ? route.assetId : undefined} editing={!!route.exhibitEdit}
          canEdit={canImport} admin={session.role === 'ADMIN'} registerLeaveGuard={registerStudioLeaveGuard}
          backLabelOverride={fromEvidence ? '返回存证中心' : undefined}
          onEdit={value => openExhibit(route.archiveId!, value)} onAsset={onAsset}
          onBack={() => {
            if (route.page === 'studio') { navigate('studio', currentProject.id, route.assetId); return; }
            if (fromEvidence) {
              const next: Route = { page: 'evidence', projectId: '', assetId: '' };
              guardNavigation(() => {
                navigation.push(liveRouteUrl(next), {
                  ...(evidenceReturnTx ? { evidenceTx: evidenceReturnTx } : {}),
                  ...(evidenceReturnProject ? { evidenceReturnProject } : {}),
                });
                setRoute(next);
              });
              return;
            }
            navigate('archives');
          }} /> :
        (route.page === 'studio' || route.page === 'analysis') && route.assetId ? <LiveStudioPage key={route.assetId}
          assetId={route.assetId} project={currentProject} session={session} notify={notify}
          registerLeaveGuard={registerStudioLeaveGuard} onBack={() => navigate('assets')} onArchives={() => navigate('archives')}
          onMakeExhibit={id=>openExhibit(id,true)} onSelectAsset={onAsset} onImport={openImport} onOpenConsole={(taskId?: string) => navigate('harness', currentProject.id, '', undefined, undefined, taskId)}
          initialAnalysisOpen={route.page === 'analysis'} initialCompareOpen={route.studioView === 'compare'}
          onExitAnalysis={() => navigate('studio', currentProject.id, route.assetId)} /> :
        route.page === 'tasks' ? <LiveJobsPage key={currentProject.id} project={currentProject} session={session} onAsset={onAsset} onLibrary={()=>navigate('assets',currentProject.id)} notify={notify} /> :
        route.page === 'archives' ? <LiveArchivesPage key={currentProject.id} project={currentProject} onMake={canImport ? id=>openExhibit(id,true) : undefined} onAsset={onAsset} onShowcase={id => navigate('archives', currentProject.id, '', undefined, id)} /> :
        <LiveOverviewPage key={currentProject.id} project={currentProject} session={session} onAsset={onAsset} onImport={openImport} onPage={navigate} />}
      </motion.div>
      </ProjectServiceBoundary>
    </main>
    <AnimatePresence>{searchOpen && <SearchDialog key="command-palette" project={currentProject} groups={navGroups} onClose={() => setSearchOpen(false)} onProject={selectProject} onAsset={onAsset} onRoute={navigateFromMenu} />}</AnimatePresence>
    <AnimatePresence>{helpOpen && <HelpModal key="help-modal" onClose={() => setHelpOpen(false)} />}</AnimatePresence>
    <AnimatePresence mode="wait">{notice && <motion.div key={notice} className="live-toast" role="status"
      onMouseEnter={() => setNoticePaused(true)} onMouseLeave={() => setNoticePaused(false)}
      onFocus={() => setNoticePaused(true)} onBlur={() => setNoticePaused(false)}
      initial={{ opacity: 0, y: 8, scale: 0.98, x: '-50%' }}
      animate={{ opacity: 1, y: 0, scale: 1, x: '-50%' }}
      exit={{ opacity: 0, y: 6, scale: 0.98, x: '-50%' }}
      transition={{ duration: .18, ease: [.23, 1, .32, 1] }}>
      {/失败|失效|错误|无法|拒绝|取消/.test(notice) ? <AlertCircle size={15} className="text-warning shrink-0" aria-hidden="true" /> :
        /已保存|已创建|已更新|已删除|已恢复|已归档|已复制/.test(notice) ? <CheckCircle2 size={15} className="text-success shrink-0" aria-hidden="true" /> :
        <Info size={15} className="text-info shrink-0" aria-hidden="true" />}
      <span>{notice}</span>
      <button className="live-icon" style={{ width: 22, height: 22 }} aria-label="关闭通知" onClick={() => { setNoticePaused(false); setNotice(''); }}><X size={14} /></button>
    </motion.div>}</AnimatePresence>
    {leaveDialog && <Modal title="离开当前编辑？" onClose={() => finishLeave(false)}>
      <p className="live-muted">当前页面还有未保存的更改。</p>
      <footer className="live-form-actions">
        <button type="button" className="live-btn secondary" autoFocus onClick={() => finishLeave(false)}>继续编辑</button>
        <button type="button" className="live-btn danger" onClick={() => finishLeave(true)}>放弃并离开</button>
      </footer>
    </Modal>}
  </div></DownloadPolicyProvider></PlatformStatusProvider></MotionConfig>;
}
function ArrowIcon() { return <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 10h13m-5-5 5 5-5 5" /></svg>; }
function SearchDialog({ project, groups, onClose, onProject, onAsset, onRoute }: { project?: Project; groups: NavigationGroup[]; onClose: () => void; onProject: (project: Project) => void; onAsset: (id: string) => void; onRoute: (route: Route) => void }) {
  const [query, setQuery] = useState(''), [search, setSearch] = useState('');
  const [projectPage, setProjectPage] = useState(1), [assetPage, setAssetPage] = useState(1);
  useEffect(() => { const timer = window.setTimeout(() => { setSearch(query.trim()); setAssetPage(1); setProjectPage(1); }, 250); return () => window.clearTimeout(timer); }, [query]);
  const projects = useRemote(`${search}|${projectPage}`, () => liveApi.projectPage(search, 'ALL', projectPage, 6));
  const results = useRemote(`${project?.id}|${search}|${assetPage}`, () => project && search ? liveApi.assets(project.id, search, assetPage, 8) : Promise.resolve({ items: [], total: 0, page: 1, size: 8 }));
  const settled = search === query.trim();
  const entries = navigationCommands(groups);
  const navigateScreen = (screen: ScreenId) => {
    const page = screen === 's04' ? 'assets' : screen === 's05-1' ? 'import' : screen === 's14' ? 'tasks' : screen === 's13' ? 'archives' : 'workspace';
    const entry = entries.find(item => item.route.page === page);
    if (entry) onRoute(entry.route);
  };
  return <CommandPaletteModal assets={[]} onClose={onClose} onNavigate={navigateScreen} onSelectAssetAndNavigate={id => onAsset(id)}
    onSearch={setQuery} searchStatus={projects.error || results.error ? apiMessage(projects.error ?? results.error) : !settled || projects.loading || (search && results.loading) ? '正在搜索…' : undefined}
    footer={<>
      {!!(projects.error || results.error) && <button className="live-text-button" onClick={() => {projects.reload(); results.reload();}}>重新搜索</button>}
      {settled && projects.data && projects.data.total > projects.data.size && <div role="group" aria-label="项目搜索分页"><small>项目</small><Pagination page={projectPage} size={6} total={projects.data.total} change={setProjectPage}/></div>}
      {settled && results.data && results.data.total > results.data.size && <div role="group" aria-label="模型搜索分页"><small>当前项目模型</small><Pagination page={assetPage} size={8} total={results.data.total} change={setAssetPage}/></div>}
    </>}
    actions={[
      ...entries.map(item => ({ label: item.label, hint: item.group, action: () => onRoute(item.route) })),
      ...(settled ? projects.data?.items ?? [] : []).map(value => ({ id: value.id, matched: true, label: displayName(value.name), hint: '项目 · ' + label(value.currentRole), action: () => onProject(value) })),
      ...(settled ? results.data?.items ?? [] : []).map(value => ({ id: value.id, matched: true, label: value.name, hint: '模型 · ' + value.id.slice(0, 8), action: () => onAsset(value.id) })),
    ]} />;
}

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AppIcon } from './AppIcon';
import { PlatformConnection } from '../features/platform/PlatformConnection';
import { useMenuKeyboard } from './useMenuKeyboard';
import { RoleNavigation } from './RoleNavigation';
import type { NavigationGroup } from '../domain/roleNavigation';
import type { Route } from '../features/production/types';
import { Pagination, useRemote } from '../features/production/ui';
import type { PageResult, Project } from '../features/production/types';

interface AccountItem {
  id: string; label: string; icon?: React.ReactNode;
  onSelect?: () => void; href?: string; disabled?: boolean;
}
export interface TopNavBarProps {
  currentProject: string;
  loadProjects: (query: string, page: number, size: number) => Promise<PageResult<Project>>;
  currentProjectId?: string;
  onSelectProjectId: (id: string) => void;
  groups: NavigationGroup[];
  route: Route;
  onNavigateRoute: (route: Route) => void;
  onOpenCommandPalette: () => void;
  onOpenHome: () => void;
  compact?: boolean;
  userBadge: { initial: string; name: string; role: string };
  accountItems: AccountItem[];
  connection?: React.ReactNode;
  environmentNote?: string;
}

/** One shared shell: project switcher, role categories, personal account menu. */
export function TopNavBar({
  currentProject, loadProjects, currentProjectId, onSelectProjectId, groups, route, onNavigateRoute,
  onOpenCommandPalette, onOpenHome, compact = false, userBadge, accountItems,
  connection, environmentNote = '',
}: TopNavBarProps) {
  const reduced = useReducedMotion();
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [projectPage, setProjectPage] = useState(1);
  const projectRef = useRef<HTMLDivElement>(null), accountRef = useRef<HTMLDivElement>(null);
  const projectTrigger = useRef<HTMLButtonElement>(null), accountTrigger = useRef<HTMLButtonElement>(null);
  const projectOpen = openMenu === 'project', accountOpen = openMenu === 'account';
  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(query.trim()); setProjectPage(1); }, 200);
    return () => window.clearTimeout(timer);
  }, [query]);
  const results = useRemote(`${projectOpen}:${search}:${projectPage}`, () => projectOpen
    ? loadProjects(search, projectPage, 8) : Promise.resolve(null));
  const projectKeyboard = useMenuKeyboard(projectOpen, open => setOpenMenu(open ? 'project' : null), projectRef, projectTrigger);
  const accountKeyboard = useMenuKeyboard(accountOpen, open => setOpenMenu(open ? 'account' : null), accountRef, accountTrigger);
  useEffect(() => {
    const outside = (event: MouseEvent) => {
      const node = event.target as Node;
      if (openMenu === 'project' && !projectRef.current?.contains(node) ||
          openMenu === 'account' && !accountRef.current?.contains(node)) setOpenMenu(null);
    };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [openMenu]);
  useEffect(() => { setOpenMenu(null); setQuery(''); }, [route.page, route.projectId, route.adminPanel, route.assetId, route.archiveId, route.studioView, userBadge.role]);
  useEffect(() => {
    const command = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') setOpenMenu(null);
    };
    window.addEventListener('keydown', command);
    return () => window.removeEventListener('keydown', command);
  }, []);
  const transition = { duration: reduced ? 0 : .16 };
  const visibleProjects = query.trim() === search ? results.data?.items ?? [] : [];
  return <header className={`kin-workspace-header top-nav shrink-0 select-none z-40 relative${compact ? ' is-compact' : ''}`}>
    <div className="kin-hd__bar">
      <div className="top-nav-brand flex items-center min-w-0">
        <a href="/" title="RE:FORM · 返回产品首页" aria-label="RE:FORM · 返回产品首页"
          className="inline-flex items-center rounded-[8px]"
          onClick={event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault(); setOpenMenu(null); onOpenHome();
          }}>
          <span className="kin-hd__tile" aria-hidden="true"><img className="kin-brand-mark" src="/brand/reform-mark.svg" width="30" height="30" alt="" /></span>
          <span className="kin-hd__wordmark">RE:FORM</span>
        </a>
        <div className="relative" ref={projectRef}>
          <button ref={projectTrigger} type="button" className="inline-flex items-center gap-1.5"
            aria-label={`切换项目：${currentProject}`} aria-expanded={projectOpen} aria-haspopup="menu"
            title={currentProject}
            onClick={() => { setQuery(''); setSearch(''); setProjectPage(1); setOpenMenu(projectOpen ? null : 'project'); }} onKeyDown={projectKeyboard.triggerKey}>
            <span className="truncate">{currentProject}</span><AppIcon name="chevron_down" size={14} />
          </button>
          <AnimatePresence>{projectOpen && <motion.div role="menu" aria-label="项目切换菜单"
            initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -3 }} transition={transition}
            onKeyDown={event => { if (event.key !== 'Tab') projectKeyboard.menuKey(event); }}
            onBlur={event => { if (event.relatedTarget instanceof Node && !projectRef.current?.contains(event.relatedTarget)) setOpenMenu(null); }}
            className="kin-project-menu absolute top-[calc(100%+8px)] left-0 w-[280px] p-1.5 shadow-xl">
            <div className="px-2 py-2 text-[12px] text-text-muted">切换当前项目</div>
            <input autoFocus aria-label="搜索可切换项目" placeholder="搜索项目…" value={query} onChange={event => setQuery(event.target.value)}
              className="kin-project-search kin-search-surface" onKeyDown={event => { if (!['Escape','Tab','ArrowDown'].includes(event.key)) event.stopPropagation(); }} />
            <div className="kin-project-menu__list">
              {visibleProjects.map(project => <button key={project.id} type="button" role="menuitem"
                className="kin-project-option" aria-current={project.id === currentProjectId ? 'true' : undefined}
                onClick={() => { projectKeyboard.restoreBeforeAction(); setOpenMenu(null); onSelectProjectId(project.id); }}>
                <span title={project.name}>{project.name}</span>{project.id === currentProjectId && <small>当前</small>}
              </button>)}
              {results.error ? <button type="button" role="menuitem" onClick={results.reload}>项目读取失败，重试</button> : !visibleProjects.length && <p role="status" className="p-3 text-[12px] text-text-muted">{results.loading || query.trim() !== search ? '正在读取项目…' : search ? '没有匹配的项目' : '暂无可切换项目'}</p>}
            </div>
            {results.data && results.data.total > results.data.size && <div role="group" aria-label="切换项目分页"><Pagination page={projectPage} size={results.data.size} total={results.data.total} change={setProjectPage}/></div>}
          </motion.div>}</AnimatePresence>
        </div>
      </div>
      <RoleNavigation groups={groups} route={route} openId={openMenu?.startsWith('module:') ? openMenu.slice(7) : null}
        onOpen={id => setOpenMenu(id ? `module:${id}` : null)} onNavigate={onNavigateRoute} />
      <div className="top-nav-actions flex items-center shrink-0">
        {connection ?? <PlatformConnection />}
        <button type="button" aria-label="打开搜索与命令面板" title="全局搜索与命令面板 (⌘K)"
          className="h-[40px] px-2 inline-flex items-center gap-1.5 text-text-secondary"
          onClick={() => { setOpenMenu(null); onOpenCommandPalette(); }}>
          <AppIcon name="search" size={15} /><span className="hidden xl:inline text-[12px]">搜索</span>
          <span className="hidden xl:inline text-[10px]">⌘K</span>
        </button>
        <div className="relative" ref={accountRef}>
          <button ref={accountTrigger} type="button" aria-label={`账号菜单：${userBadge.name}`}
            aria-expanded={accountOpen} aria-haspopup="menu" className="h-[40px] px-2 inline-flex items-center gap-1.5"
            onClick={() => setOpenMenu(accountOpen ? null : 'account')} onKeyDown={accountKeyboard.triggerKey}>
            <span className="w-6 h-6 flex items-center justify-center text-[12px]">{userBadge.initial}</span>
            <span className="hidden xl:inline text-[12px]">{userBadge.name}</span><AppIcon name="chevron_down" size={13} />
          </button>
          <AnimatePresence>{accountOpen && <motion.div role="menu" aria-label="个人账号菜单"
            initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -3 }} transition={transition}
            onKeyDown={accountKeyboard.menuKey} className="kin-account-menu absolute top-[calc(100%+8px)] right-0 w-[236px] p-1.5 shadow-xl">
            <div className="px-2 py-3 border-b border-border-subtle mb-1">
              <strong className="block text-[13px] font-medium truncate">{userBadge.name}</strong>
              <span className="text-[11px] text-text-muted">{userBadge.role}</span>
            </div>
            {accountItems.map(item => <button key={item.id} type="button" role="menuitem" disabled={item.disabled}
              className="kin-account-option" onClick={() => { accountKeyboard.restoreBeforeAction(); setOpenMenu(null); item.onSelect?.(); }}>
              {item.icon}<span>{item.label}</span>
            </button>)}
            {environmentNote && <p className="px-2 py-2 border-t border-border-subtle mt-1 text-[10px] text-text-muted">{environmentNote}</p>}
          </motion.div>}</AnimatePresence>
        </div>
      </div>
    </div>
  </header>;
}

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ScreenId } from '../types';
import { AppIcon } from './AppIcon';
import { MagneticItem } from './MagneticItem';
import { PlatformConnection } from '../features/platform/PlatformConnection';
import { useMenuKeyboard } from './useMenuKeyboard';

export interface TopNavBarProps {
  currentScreen: ScreenId;
  currentProject: string;
  onSelectProject: (projectName: string) => void;
  onNavigate: (screen: ScreenId) => void;
  onOpenCommandPalette: () => void;
  onOpenHelp: () => void;
  compact?: boolean;
  userBadge?: { initial: string; name: string; role: string };
  /** Project data and actions are injected into the shared navigation shell. */
  projects?: { id: string; name: string; assetCount?: number }[];
  currentProjectId?: string;
  onSelectProjectId?: (id: string) => void;
  hrefForScreen?: (screen: ScreenId) => string;
  accountItems?: { id: string; label: string; icon?: React.ReactNode; onSelect?: () => void; href?: string; disabled?: boolean }[];
  connection?: React.ReactNode;
  environmentNote?: string;
  canImport?: boolean;
  onOpenHome?: () => void;
  projectItems?: { id: string; label: string; onSelect: () => void }[];
}

interface PrimaryNavItem {
  id: ScreenId;
  href: string;
  label: string;
  match: (s: ScreenId) => boolean;
}

const PRIMARY_NAV_ITEMS: PrimaryNavItem[] = [
  {
    id: 's08',
    href: '#workspace',
    label: '工作空间',
    match: (s) =>
      s === 's08' || s === 's07' || s === 's09' || s === 's10' || s === 's01' || s === 's02',
  },
  {
    id: 's04',
    href: '#assets',
    label: '资产库',
    match: (s) => s === 's04' || s.startsWith('s05'),
  },
  {
    id: 's14',
    href: '#runs',
    label: '修复任务',
    match: (s) => s === 's14',
  },
  {
    id: 's13',
    href: '#archives',
    label: '归档',
    match: (s) => s === 's13',
  },
];
function navigationHref(screen: ScreenId) {
  const url = new URL(window.location.href);
  url.searchParams.set('screen', screen);
  url.searchParams.delete('run');
  url.hash = '';
  return `${url.pathname}${url.search}`;
}
function shouldUseNativeNavigation(event: React.MouseEvent<HTMLAnchorElement>) {
  return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

/**
 * Unified 72px (64px compact) Top Capsule Navigation Bar for RE:FORM:
 * - Left: RE:FORM typographic mark + Project Dropdown (migrates Overview & Projects cleanly)
 * - Center: 44px deep-gray capsule track (~440-460px) with ONE shared graphite sliding indicator
 *   (4px inset, ~300ms spring glide & width adaptation, link semantics <a>, 2.5px visual-only magnet)
 * - Right: Search (⌘K), Acquisition entry (S15), and Account Menu (migrates Settings/Help/Import)
 */
export const TopNavBar: React.FC<TopNavBarProps> = ({
  currentScreen,
  currentProject,
  onSelectProject,
  onNavigate,
  onOpenCommandPalette,
  onOpenHelp,
  compact = false,
  userBadge = { initial: '林', name: '林工', role: '操作员' },
  projects = [],
  currentProjectId,
  onSelectProjectId,
  hrefForScreen = navigationHref,
  accountItems,
  connection,
  environmentNote = '权限由服务端判定 · 当前为交互演示环境',
  canImport = true,
  onOpenHome,
  projectItems = [],
}) => {
  const prefersReducedMotion = useReducedMotion();
  const trackRef = useRef<HTMLDivElement>(null);
  const linkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const projectMenuRef = useRef<HTMLDivElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const projectTrigger = useRef<HTMLButtonElement>(null), accountTrigger = useRef<HTMLButtonElement>(null);

  const [hoveredNav, setHoveredNav] = useState<ScreenId | null>(null);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const projectKeyboard = useMenuKeyboard(projectMenuOpen, open => { setProjectMenuOpen(open); if(open)setAccountMenuOpen(false); }, projectMenuRef, projectTrigger);
  const accountKeyboard = useMenuKeyboard(accountMenuOpen, open => { setAccountMenuOpen(open); if(open)setProjectMenuOpen(false); }, accountMenuRef, accountTrigger);

  const activeNavItem =
    PRIMARY_NAV_ITEMS.find((item) => item.match(currentScreen)) ?? null;

  const [sliderRect, setSliderRect] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const measureActiveLink = useCallback(() => {
    if (!activeNavItem) {
      setSliderRect((prev) => ({ ...prev, ready: false }));
      return;
    }
    const el = linkRefs.current[activeNavItem.id];
    if (!el) return;
    setSliderRect(previous => previous.left === el.offsetLeft && previous.width === el.offsetWidth && previous.ready ? previous : {
      left: el.offsetLeft, width: el.offsetWidth, ready: true,
    });
  }, [activeNavItem]);

  useLayoutEffect(() => {
    measureActiveLink();
  }, [measureActiveLink, compact]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const ro = new ResizeObserver(() => measureActiveLink());
    ro.observe(track);
    return () => ro.disconnect();
  }, [measureActiveLink]);

  // Close popovers on outside click or Escape
  useEffect(() => {
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (projectMenuRef.current && !projectMenuRef.current.contains(target)) {
        setProjectMenuOpen(false);
      }
      if (accountMenuRef.current && !accountMenuRef.current.contains(target)) {
        setAccountMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProjectMenuOpen(false);
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  return (
    <header
      className={`kin-workspace-header top-nav shrink-0 select-none z-40 relative${compact ? ' is-compact' : ''}`}
    >
      <div className="kin-hd__bar">
      {/* Left Zone: RE:FORM Wordmark + Project Switcher Dropdown */}
      <div className="top-nav-brand flex items-center gap-sm min-w-0 shrink-0" ref={projectMenuRef}>
        <a
          href="/"
          onClick={(e) => {
            if (shouldUseNativeNavigation(e)) return;
            if (onOpenHome) { e.preventDefault(); onOpenHome(); }
          }}
          className="inline-flex items-center gap-sm text-left group focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 rounded-[6px] py-1 pr-1"
          title="RE:FORM · 返回产品首页"
          aria-label="RE:FORM · 返回产品首页"
        >
          <span className="kin-hd__tile" aria-hidden="true"><img className="kin-brand-mark" src="/brand/reform-mark.svg" width="30" height="30" alt="" /></span>
          <span className="kin-hd__wordmark font-heading text-[16px] font-semibold tracking-[0.06em] text-[#F0EEE9] group-hover:text-[#EDB263] transition-colors duration-150">
            RE:FORM
          </span>
        </a>

        <div className="relative">
          <button
            type="button"
            ref={projectTrigger}
            aria-label={`切换项目：${currentProject}`}
            onKeyDown={projectKeyboard.triggerKey}
            onClick={() => {
              setProjectMenuOpen((v) => !v);
              setAccountMenuOpen(false);
            }}
            aria-expanded={projectMenuOpen}
            aria-haspopup="menu"
            className={`h-[34px] px-sm rounded-[6px] inline-flex items-center gap-1.5 text-[13px] font-label transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 ${
              projectMenuOpen
                ? 'bg-[#24282B] text-[#F0EEE9] border border-[#3A4148]'
                : 'text-[#BBC0C5] hover:text-[#F0EEE9] hover:bg-[#1C1F21] border border-transparent'
            }`}
          >
            <span className="max-w-[140px] lg:max-w-[180px] truncate">{currentProject}</span>
            <AppIcon
              name="chevron_down"
              size={14}
              className={`text-[#929CA5] transition-transform duration-150 ${
                projectMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          <AnimatePresence>
            {projectMenuOpen && (
              <motion.div
                role="menu"
                aria-label="项目与工作空间菜单"
                onKeyDown={projectKeyboard.menuKey}
                onClickCapture={projectKeyboard.restoreBeforeAction}
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: prefersReducedMotion ? 0.01 : 0.16, ease: [0.2, 0, 0, 1] }}
                className="absolute top-[calc(100%+8px)] left-0 w-[264px] rounded-[10px] bg-[#24282B] border border-[#33393E] shadow-[0_18px_40px_rgba(0,0,0,0.52)] overflow-hidden z-50"
              >
                <div className="px-md py-sm border-b border-[#33393E]/70">
                  <span className="font-caption text-[12px] text-[#929CA5]">切换当前项目</span>
                </div>
                <div className="p-xs flex flex-col gap-0.5 max-h-[260px] overflow-y-auto">
                  {projects.map((proj) => {
                    const active = currentProjectId ? proj.id === currentProjectId : proj.name === currentProject;
                    return (
                      <button
                        key={proj.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          if (onSelectProjectId) onSelectProjectId(proj.id);
                          else onSelectProject(proj.name);
                          setProjectMenuOpen(false);
                        }}
                        className={`w-full px-sm py-2 rounded-[6px] flex items-center justify-between text-left transition-colors duration-150 ${
                          active
                            ? 'bg-[#2C3135] text-[#F0EEE9]'
                            : 'text-[#BBC0C5] hover:bg-[#2C3135]/70 hover:text-[#F0EEE9]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-[5px] h-[5px] rounded-full shrink-0 ${
                              active ? 'bg-[#EDB263]' : 'bg-transparent'
                            }`}
                          />
                          <span className="font-label text-[13px] truncate">{proj.name}</span>
                        </div>
                        <span className="font-technical text-[11px] text-[#929CA5] shrink-0">
                          {proj.assetCount === undefined ? (active ? '当前' : '') : `${proj.assetCount} 项`}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="p-xs border-t border-[#33393E]/70 bg-[#1C1F21]/70 flex flex-col gap-0.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onNavigate('s01');
                      setProjectMenuOpen(false);
                    }}
                    className={`w-full px-sm py-2 rounded-[6px] flex items-center justify-between text-left font-label text-[13px] transition-colors ${
                      currentScreen === 's01'
                        ? 'bg-[#2C3135] text-[#EDB263]'
                        : 'text-[#BBC0C5] hover:bg-[#2C3135]/70 hover:text-[#F0EEE9]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <AppIcon name="dashboard" size={14} className="text-[#929CA5]" />
                      工作概览
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onNavigate('s02');
                      setProjectMenuOpen(false);
                    }}
                    className={`w-full px-sm py-2 rounded-[6px] flex items-center justify-between text-left font-label text-[13px] transition-colors ${
                      currentScreen === 's02'
                        ? 'bg-[#2C3135] text-[#EDB263]'
                        : 'text-[#BBC0C5] hover:bg-[#2C3135]/70 hover:text-[#F0EEE9]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <AppIcon name="folder_open" size={14} className="text-[#929CA5]" />
                      全部项目
                    </span>
                  </button>
                  {projectItems.map(item => <button key={item.id} type="button" role="menuitem" onClick={() => { item.onSelect(); setProjectMenuOpen(false); }} className="w-full px-sm py-2 rounded-[6px] flex items-center gap-2 text-left font-label text-[13px] text-[#BBC0C5] hover:bg-[#2C3135]/70 hover:text-[#F0EEE9] transition-colors"><AppIcon name="folder_open" size={14} />{item.label}</button>)}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canImport}
                    title={!canImport ? '当前项目角色没有导入权限' : undefined}
                    onClick={() => {
                      onNavigate('s05-1');
                      setProjectMenuOpen(false);
                    }}
                    className="w-full px-sm py-2 rounded-[6px] flex items-center justify-between text-left font-label text-[13px] text-[#EDB263] hover:bg-[#2C3135]/70 transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <AppIcon name="upload_file" size={14} />
                      导入新模型
                    </span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Center Zone: 44px Deep-Gray Capsule Pill Track with ONE Shared Graphite Sliding Indicator */}
      <nav
        aria-label="主模块导航"
        className="top-nav-modules flex items-center justify-center min-w-0"
      >
        <div
          ref={trackRef}
          className={`relative inline-flex items-center ${
            compact
              ? 'h-[40px] w-auto min-w-[316px] lg:w-[400px] xl:w-[452px]'
              : 'h-[44px] w-auto min-w-[348px] lg:w-[416px] xl:w-[456px]'
          } p-[4px] rounded-full bg-[#181B1D] border border-[#2C3237] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]`}
        >
          {/* Single Shared Graphite Active Slider (4px inset, ~300ms spring glide & width adaptation) */}
          {sliderRect.ready && (
            <motion.div
              aria-hidden="true"
              data-testid="pill-nav-active-slider"
              initial={false}
              animate={{
                x: sliderRect.left - 4,
                width: sliderRect.width,
              }}
              transition={
                prefersReducedMotion
                  ? { duration: 0.01 }
                  : { type: 'spring', stiffness: 380, damping: 32, mass: 0.8 }
              }
              className="absolute top-[4px] bottom-[4px] left-[4px] rounded-full bg-[#262B30] border border-[#3B4249]/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_2px_8px_rgba(0,0,0,0.34)] pointer-events-none"
            />
          )}

          {PRIMARY_NAV_ITEMS.map((item) => {
            const isActive = activeNavItem?.id === item.id;
            const isHovered = hoveredNav === item.id && !isActive;

            return (
              <a
                key={item.id}
                ref={(el) => {
                  linkRefs.current[item.id] = el;
                }}
                href={hrefForScreen(item.id)}
                aria-current={isActive ? 'page' : undefined}
                onClick={(e) => {
                  if (shouldUseNativeNavigation(e)) return;
                  e.preventDefault();
                  onNavigate(item.id);
                }}
                onMouseEnter={() => setHoveredNav(item.id)}
                onMouseLeave={() => setHoveredNav(null)}
                className={`relative z-10 flex-1 h-full px-md rounded-full inline-flex items-center justify-center font-label text-[13px] whitespace-nowrap transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 ${
                  isActive
                    ? 'text-[#F0EEE9]'
                    : 'text-[#929CA5] hover:text-[#E2E5E8]'
                }`}
              >
                {/* Local Hover Highlight — visually separate, NEVER moves the active slider */}
                {isHovered && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full bg-[#202428]/80 pointer-events-none transition-opacity duration-150"
                  />
                )}
                <MagneticItem maxOffset={2.5} className="relative z-10 w-full h-full">
                  <span className="inline-flex items-center gap-1.5">
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="w-[5px] h-[5px] rounded-full bg-[#EDB263] shrink-0"
                      />
                    )}
                    <span>{item.label}</span>
                  </span>
                </MagneticItem>
              </a>
            );
          })}
        </div>
      </nav>

      {/* Right Zone: Search (⌘K), Acquisition Entry (S15), Account Menu */}
      <div className="top-nav-actions flex items-center gap-sm shrink-0">
        {connection ?? <PlatformConnection />}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          title="全局搜索与命令面板 (⌘K)"
          aria-label="打开搜索与命令面板"
          className="h-[34px] px-sm rounded-full bg-[#1C1F21] hover:bg-[#24282B] border border-[#2D3338] hover:border-[#3E464D] text-[#929CA5] hover:text-[#F0EEE9] inline-flex items-center gap-1.5 transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80"
        >
          <AppIcon name="search" size={14} />
          <span className="hidden xl:inline font-caption text-[12px] text-[#929CA5]">搜索</span>
          <span className="font-technical text-[11px] text-[#7E8892] px-1 rounded bg-[#141617] border border-[#2B3136]">
            ⌘K
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('s15')}
          title="采集与接入（原厂导出文件）"
          aria-label="采集与接入"
          className={`h-[34px] px-sm rounded-full inline-flex items-center gap-1.5 font-label text-[12.5px] transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 ${
            currentScreen === 's15'
              ? 'bg-[#2B251D] text-[#EDB263] border border-[#EDB263]/40'
              : 'bg-[#1C1F21] hover:bg-[#24282B] border border-[#2D3338] text-[#BBC0C5] hover:text-[#F0EEE9]'
          }`}
        >
          <AppIcon name="cable" size={14} />
          <span className="hidden lg:inline">采集接入</span>
        </button>

        {/* Account Menu */}
        <div className="relative" ref={accountMenuRef}>
          <button
            type="button"
            ref={accountTrigger}
            onKeyDown={accountKeyboard.triggerKey}
            onClick={() => {
              setAccountMenuOpen((v) => !v);
              setProjectMenuOpen(false);
            }}
            aria-expanded={accountMenuOpen}
            aria-haspopup="menu"
            aria-label={`账号菜单：${userBadge.name}`}
            className={`h-[34px] pl-[5px] pr-2 rounded-full inline-flex items-center gap-1.5 border transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/80 ${
              accountMenuOpen
                ? 'bg-[#24282B] border-[#434B53] text-[#F0EEE9]'
                : 'bg-[#1C1F21] hover:bg-[#24282B] border-[#2D3338] text-[#BBC0C5]'
            }`}
          >
            <span className="w-[24px] h-[24px] rounded-full bg-[#2B3035] border border-[#3E464E] flex items-center justify-center font-label text-[11px] text-[#F0EEE9]">
              {userBadge.initial}
            </span>
            <span className="hidden xl:inline font-label text-[12.5px] text-[#D8DCE0]">
              {userBadge.name}
            </span>
            <AppIcon name="chevron_down" size={13} className="text-[#929CA5]" />
          </button>

          <AnimatePresence>
            {accountMenuOpen && (
              <motion.div
                role="menu"
                aria-label="账号与系统设置菜单"
                onKeyDown={accountKeyboard.menuKey}
                onClickCapture={accountKeyboard.restoreBeforeAction}
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: prefersReducedMotion ? 0.01 : 0.16, ease: [0.2, 0, 0, 1] }}
                className="absolute top-[calc(100%+8px)] right-0 w-[236px] rounded-[10px] bg-[#24282B] border border-[#33393E] shadow-[0_18px_40px_rgba(0,0,0,0.52)] overflow-hidden z-50"
              >
                <div className="px-md py-sm border-b border-[#33393E]/70 flex items-center gap-sm">
                  <span className="w-[30px] h-[30px] rounded-full bg-[#2E3439] border border-[#444C54] flex items-center justify-center font-label text-[12px] text-[#F0EEE9]">
                    {userBadge.initial}
                  </span>
                  <div className="min-w-0">
                    <div className="font-label text-[13px] text-[#F0EEE9] truncate">
                      {userBadge.name}
                    </div>
                    <div className="font-caption text-[11px] text-[#929CA5]">
                      {userBadge.role} · 团队工作区
                    </div>
                  </div>
                </div>

                <div className="p-xs flex flex-col gap-0.5">
                  {accountItems ? accountItems.map(item => item.href ? <a key={item.id} role="menuitem" href={item.href}
                    className="w-full px-sm py-2 rounded-[6px] flex items-center gap-2 text-left font-label text-[13px] text-[#BBC0C5] hover:bg-[#2C3135]/70 hover:text-[#F0EEE9] transition-colors">
                    {item.icon}{item.label}
                  </a> : <button key={item.id} type="button" role="menuitem" disabled={item.disabled}
                    onClick={() => { item.onSelect?.(); setAccountMenuOpen(false); }}
                    className="w-full px-sm py-2 rounded-[6px] flex items-center gap-2 text-left font-label text-[13px] text-[#BBC0C5] hover:bg-[#2C3135]/70 hover:text-[#F0EEE9] disabled:opacity-40 transition-colors">
                    {item.icon}{item.label}
                  </button>) : <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onNavigate('s17');
                      setAccountMenuOpen(false);
                    }}
                    className={`w-full px-sm py-2 rounded-[6px] flex items-center justify-between text-left font-label text-[13px] transition-colors ${
                      currentScreen === 's17'
                        ? 'bg-[#2C3135] text-[#EDB263]'
                        : 'text-[#BBC0C5] hover:bg-[#2C3135]/70 hover:text-[#F0EEE9]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <AppIcon name="settings" size={14} className="text-[#929CA5]" />
                      资源与 AI 配置
                    </span>
                    <span className="font-technical text-[11px] text-[#929CA5]">S17</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onNavigate('s15');
                      setAccountMenuOpen(false);
                    }}
                    className="w-full px-sm py-2 rounded-[6px] flex items-center justify-between text-left font-label text-[13px] text-[#BBC0C5] hover:bg-[#2C3135]/70 hover:text-[#F0EEE9] transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <AppIcon name="cable" size={14} className="text-[#929CA5]" />
                      采集与同步服务
                    </span>
                    <span className="font-technical text-[11px] text-[#929CA5]">S15</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onOpenHelp();
                      setAccountMenuOpen(false);
                    }}
                    className="w-full px-sm py-2 rounded-[6px] flex items-center justify-between text-left font-label text-[13px] text-[#BBC0C5] hover:bg-[#2C3135]/70 hover:text-[#F0EEE9] transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <AppIcon name="help" size={14} className="text-[#929CA5]" />
                      三维相机与操作帮助
                    </span>
                  </button>
                  </>}
                </div>

                <div className="px-md py-2 border-t border-[#33393E]/70 bg-[#1C1F21]/70">
                  <span className="font-caption text-[11px] text-[#929CA5]">
                    {environmentNote}
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
      </div>
    </header>
  );
};

export const NavSidebar = TopNavBar;

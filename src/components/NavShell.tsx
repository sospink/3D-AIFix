import React from 'react';
import { ScreenId } from '../types';
import { AppIcon } from './AppIcon';

interface TopNavBarProps {
  currentScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
  onOpenCommandPalette?: () => void;
  onOpenHelp?: () => void;
  compact?: boolean;
  userBadge?: { initial: string; name: string; role: string };
}

const PRIMARY_NAV_ITEMS: { id: ScreenId; label: string; match: (s: ScreenId) => boolean }[] = [
  {
    id: 's08',
    label: '工作台',
    match: (s) => s === 's07' || s === 's08' || s === 's09' || s === 's10',
  },
  {
    id: 's04',
    label: '资产库',
    match: (s) => s === 's04' || s.startsWith('s05'),
  },
  {
    id: 's02',
    label: '项目',
    match: (s) => s === 's02',
  },
  {
    id: 's14',
    label: '修复任务',
    match: (s) => s === 's14',
  },
  {
    id: 's13',
    label: '归档中心',
    match: (s) => s === 's13',
  },
];

export const TopNavBar: React.FC<TopNavBarProps> = ({
  currentScreen,
  onNavigate,
  onOpenCommandPalette,
  onOpenHelp,
  compact = false,
  userBadge = { initial: '林', name: '林工', role: '操作员' },
}) => {
  return (
    <header
      className={`${
        compact ? 'h-[42px]' : 'h-[46px]'
      } shrink-0 w-full bg-[#111315] border-b border-[#22262B] px-lg flex items-center justify-between gap-xl select-none z-30`}
    >
      {/* Zone 1: Clean Brand Wordmark (opens Overview S01) */}
      <button
        type="button"
        onClick={() => onNavigate('s01')}
        title="RE:FORM 工作概览"
        className="inline-flex items-center gap-sm whitespace-nowrap shrink-0 text-left group focus:outline-none focus-visible:ring-1 focus-visible:ring-primary rounded-[4px]"
      >
        <span className="w-[24px] h-[24px] rounded-[4px] bg-[#1B1F23] border border-[#2C3238] flex items-center justify-center text-primary font-heading text-[10px] font-semibold tracking-tight group-hover:border-primary/50 transition-colors">
          R:F
        </span>
        <span
          className={`font-heading text-[13.5px] font-semibold tracking-wide transition-colors ${
            currentScreen === 's01'
              ? 'text-primary'
              : 'text-text-primary group-hover:text-primary'
          }`}
        >
          RE:FORM
        </span>
      </button>

      {/* Zone 2: Clean Single-Line Typographic Primary Navigation */}
      <nav aria-label="主导航" className="flex items-center gap-lg h-full overflow-x-auto">
        {PRIMARY_NAV_ITEMS.map((item) => {
          const active = item.match(currentScreen);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative h-full inline-flex items-center px-xs font-label text-[13px] whitespace-nowrap shrink-0 transition-colors duration-150 ${
                active
                  ? 'text-text-primary'
                  : 'text-[#848E98] hover:text-text-primary'
              }`}
            >
              <span>{item.label}</span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px] bg-primary rounded-t"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Restrained Studio Utility Controls */}
      <div className="flex items-center gap-xs shrink-0">
        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            title="命令面板 (⌘K)"
            aria-label="打开命令面板"
            className="h-[28px] px-sm mr-xs rounded-[4px] bg-[#171A1D] hover:bg-[#21252A] border border-[#282E34] text-[#8E98A2] hover:text-text-primary font-technical text-[11px] inline-flex items-center gap-1 whitespace-nowrap transition-colors duration-150"
          >
            <AppIcon name="search" size={12} />
            <span>⌘K</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onNavigate('s15')}
          title="采集与接入"
          aria-label="采集与接入"
          className={`w-[30px] h-[30px] rounded-[4px] flex items-center justify-center transition-colors duration-150 ${
            currentScreen === 's15'
              ? 'bg-[#211D18] text-primary'
              : 'text-[#7E8892] hover:text-text-primary hover:bg-[#1A1E22]'
          }`}
        >
          <AppIcon name="cable" size={16} />
        </button>
        {onOpenHelp && (
          <button
            type="button"
            onClick={onOpenHelp}
            title="相机与操作帮助"
            aria-label="相机与操作帮助"
            className="w-[30px] h-[30px] rounded-[4px] text-[#7E8892] hover:text-text-primary hover:bg-[#1A1E22] flex items-center justify-center transition-colors duration-150"
          >
            <AppIcon name="help" size={16} />
          </button>
        )}
        <button
          type="button"
          onClick={() => onNavigate('s17')}
          title="系统设置"
          aria-label="系统设置"
          className={`w-[30px] h-[30px] rounded-[4px] flex items-center justify-center transition-colors duration-150 ${
            currentScreen === 's17'
              ? 'bg-[#211D18] text-primary'
              : 'text-[#7E8892] hover:text-text-primary hover:bg-[#1A1E22]'
          }`}
        >
          <AppIcon name="settings" size={16} />
        </button>
        <div
          title={`${userBadge.name} · ${userBadge.role}`}
          className="ml-xs w-[26px] h-[26px] rounded-full bg-[#1E2226] border border-[#30363C] flex items-center justify-center text-[11px] font-label text-text-secondary shrink-0"
        >
          {userBadge.initial}
        </div>
      </div>
    </header>
  );
};

// Keep NavSidebar alias pointing to TopNavBar for clean backwards compatibility
export const NavSidebar = TopNavBar;

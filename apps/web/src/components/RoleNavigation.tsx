import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import type { NavigationGroup } from '../domain/roleNavigation';
import { activeNavigationGroup, navigationEntryActive } from '../domain/roleNavigation';
import type { Route } from '../features/production/types';
import { liveRouteUrl } from '../features/production/route';
import { useMenuKeyboard } from './useMenuKeyboard';
import { MagneticItem } from './MagneticItem';
import './RoleNavigation.css';

interface Props {
  groups: NavigationGroup[];
  route: Route;
  openId: string | null;
  onOpen: (id: string | null) => void;
  onNavigate: (route: Route) => void;
}

export function RoleNavigation({ groups, route, openId, onOpen, onNavigate }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const move = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const next = (groups.findIndex(group => group.id === id) + (event.key === 'ArrowRight' ? 1 : -1) + groups.length) % groups.length;
    track.current?.querySelectorAll<HTMLButtonElement>('[data-nav-group]')[next]?.focus();
    if (openId) onOpen(groups[next].items.length > 1 ? groups[next].id : null);
  };
  const reduced = useReducedMotion();
  const active = activeNavigationGroup(groups, route);
  return <nav aria-label="主模块导航" className="top-nav-modules role-navigation">
    <div ref={track} className="role-navigation__track">
      {groups.map(group => group.items.length === 1 ? <button type="button" key={group.id} data-nav-group={group.id} className="role-navigation__trigger"
        aria-current={active === group.id ? 'page' : undefined} onKeyDown={event => move(event, group.id)}
        onClick={() => { onOpen(null); onNavigate(group.items[0].route); }}>
        {active === group.id && <motion.span layoutId="role-navigation-active" className="role-navigation__active" aria-hidden="true" transition={reduced ? {duration:0} : {type:"spring",stiffness:380,damping:32,mass:.8}}/>}
        <MagneticItem maxOffset={2} className="role-navigation__label">{group.label}</MagneticItem>
      </button> : <NavigationGroupMenu key={group.id} group={group} route={route}
        active={group.id === active} open={group.id === openId} onOpen={open => onOpen(open ? group.id : null)}
        onNavigate={onNavigate} onMove={event => move(event, group.id)} />)}
    </div>
  </nav>;
}

function NavigationGroupMenu({ group, route, active, open, onOpen, onNavigate, onMove }: {
  group: NavigationGroup; route: Route; active: boolean; open: boolean;
  onOpen: (open: boolean) => void; onNavigate: (route: Route) => void;
  onMove: (event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const keyboard = useMenuKeyboard(open, onOpen, menu, trigger);
  const [position, setPosition] = useState({ left: 12, top: 70, width: 292, maxHeight: 440 });
  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const place = () => {
      const anchor = trigger.current!.getBoundingClientRect();
      const width = Math.min(292, window.innerWidth - 24);
      setPosition({
        width, left: Math.max(12, Math.min(anchor.left, window.innerWidth - width - 12)),
        top: anchor.bottom + 10, maxHeight: Math.max(120, window.innerHeight - anchor.bottom - 24),
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => {
      const node = event.target as Node;
      if (!menu.current?.contains(node) && !trigger.current?.contains(node)) onOpen(false);
    };
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, [open, onOpen]);
  return <>
    <button ref={trigger} type="button" data-nav-group={group.id} className="role-navigation__trigger"
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? `nav-menu-${group.id}` : undefined}
      aria-current={active ? 'true' : undefined}
      onClick={() => onOpen(!open)} onKeyDown={event => { onMove(event); keyboard.triggerKey(event); }}>
      {active && <motion.span layoutId="role-navigation-active" className="role-navigation__active" aria-hidden="true"
        transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 32 }} />}
      <MagneticItem maxOffset={2} className="role-navigation__label"><span>{group.label}</span><ChevronDown size={12} /></MagneticItem>
    </button>
    {typeof document !== 'undefined' && createPortal(<AnimatePresence>{open && <motion.div
      key={group.id} ref={menu} id={`nav-menu-${group.id}`} role="menu" aria-label={`${group.label}子菜单`}
      className="role-navigation__menu" style={position} onKeyDown={keyboard.menuKey}
      initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -3 }}
      transition={{ duration: reduced ? 0 : .16 }}>
      {group.items.map(item => item.disabled
        ? <div key={item.id} role="menuitem" aria-disabled="true" className="role-navigation__item is-disabled">
          <strong>{item.label}</strong><span>{item.description}</span>
        </div>
        : <a key={item.id} role="menuitem" href={liveRouteUrl(item.route)}
          aria-current={navigationEntryActive(item, route) ? 'page' : undefined} className="role-navigation__item"
          onClick={event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault(); keyboard.restoreBeforeAction(); onOpen(false); onNavigate(item.route);
          }}>
          <strong>{item.label}<ArrowUpRight size={13} /></strong><span>{item.description}</span>
        </a>)}
    </motion.div>}</AnimatePresence>, document.body)}
  </>;
}

import { useEffect, useRef, type KeyboardEvent, type RefObject } from 'react';
import { menuItemIndex } from './menuKeyboard';

export function useMenuKeyboard(open: boolean, change: (open: boolean) => void,
  container: RefObject<HTMLDivElement | null>, trigger: RefObject<HTMLButtonElement | null>) {
  const initial = useRef<'first' | 'last'>('first');
  const enabled = () => Array.from(container.current?.querySelectorAll<HTMLElement>(
    '[role="menuitem"]:not(:disabled):not([aria-disabled="true"])') ?? []);
  useEffect(() => {
    if (!open) return;
    const items = enabled();
    items.forEach(item => { item.tabIndex = -1; });
    (initial.current === 'last' ? items.at(-1) : items[0])?.focus();
  }, [open]);
  return {
    triggerKey: (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault(); event.stopPropagation();
      initial.current = event.key === 'ArrowUp' ? 'last' : 'first';
      if (open) {
        const items = enabled();
        (initial.current === 'last' ? items.at(-1) : items[0])?.focus();
      } else change(true);
    },
    menuKey: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === 'Escape' || event.key === 'Tab') {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); }
        change(false); trigger.current?.focus(); return;
      }
      const items = enabled(), next = menuItemIndex(event.key, items.indexOf(document.activeElement as HTMLElement), items.length);
      if (next !== null) { event.preventDefault(); items[next]?.focus(); }
    },
    restoreBeforeAction: () => trigger.current?.focus(),
  };
}

import { allowLeaving, requestLeaveApproval, type LeaveGuardRef } from '../features/production/leaveGuard';

export const APPLICATION_NAVIGATION = 'aifix:navigate';
const INDEX = '__reformHistoryIndex';
const position = (state: unknown): number | null => {
  const value = state && typeof state === 'object' ? (state as Record<string, unknown>)[INDEX] : null;
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
};
const indexed = (state: unknown, index: number) => ({
  ...(state && typeof state === 'object' && !Array.isArray(state) ? state : {}),
  [INDEX]: index,
});

export interface ApplicationNavigation {
  guard: LeaveGuardRef;
  push: (url: string, state?: Record<string, unknown>) => void;
  listen: () => () => void;
}

/** Guard native Back/Forward before either application shell can unmount a page. */
export function createNavigationHistory(target: Window): ApplicationNavigation {
  const guard: LeaveGuardRef = { current: null };
  const url = () => target.location.pathname + target.location.search + target.location.hash;
  let current = { url: url(), index: position(target.history.state) ?? 0, state: target.history.state as unknown };
  current.state = indexed(current.state, current.index);
  target.history.replaceState(current.state, '', current.url);
  let restoring = false;
  let afterRestore: (() => void) | null = null;
  let authorized: { url: string; index: number | null } | null = null;
  const traversed = (event: Event) => {
    const next = { url: url(), index: position(target.history.state), state: target.history.state as unknown };
    if (restoring) {
      restoring = false;
      event.stopImmediatePropagation();
      // Native traversal normally returns the exact existing entry. If an
      // external history writer changed it, keep the still-mounted page intact.
      if (next.url !== current.url || next.index !== current.index) {
        if (next.index !== null && next.index !== current.index) {
          restoring = true;
          target.history.go(current.index - next.index);
          return;
        }
        target.history.replaceState(current.state, '', current.url);
      }
      const resume = afterRestore;
      afterRestore = null;
      resume?.();
      return;
    }
    const approved = authorized?.url === next.url && authorized.index === next.index;
    authorized = null;
    if (next.url !== current.url && !approved && !allowLeaving(guard)) {
      event.stopImmediatePropagation();
      const returnToTarget = () => {
        authorized = next;
        target.history.go(next.index === null || next.index === current.index ? -1 : next.index - current.index);
      };
      if (next.index !== null && next.index !== current.index) {
        restoring = true;
        target.history.go(current.index - next.index);
      } else {
        // Compatibility for entries created before indexed navigation shipped.
        // Recreate the current entry; newly managed entries retain Back/Forward.
        target.history.pushState(current.state, '', current.url);
      }
      requestLeaveApproval(guard, () => {
        if (restoring) afterRestore = returnToTarget;
        else returnToTarget();
      });
      return;
    }
    const nextIndex = next.index ?? current.index - 1;
    current = { url: next.url, index: nextIndex, state: indexed(next.state, nextIndex) };
    if (next.index === null) target.history.replaceState(current.state, '', current.url);
  };
  return {
    guard,
    push(nextUrl, metadata = {}) {
      if (restoring) return;
      const state = indexed(metadata, current.index + 1);
      target.history.pushState(state, '', nextUrl);
      current = { url: url(), index: current.index + 1, state };
      // Only already-authorized application actions call push; a synthetic
      // popstate would ask the same dirty-form question a second time.
      target.dispatchEvent(new Event(APPLICATION_NAVIGATION));
    },
    listen() {
      target.addEventListener('popstate', traversed, true);
      return () => target.removeEventListener('popstate', traversed, true);
    },
  };
}

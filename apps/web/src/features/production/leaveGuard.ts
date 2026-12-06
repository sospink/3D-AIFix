export interface LeaveGuardRef { current: (() => boolean) | null; }
/** A departing screen cannot clear a newer screen's registration. */
export function registerLeaveGuard(ref: LeaveGuardRef, guard: () => boolean) {
  ref.current = guard;
  return () => { if (ref.current === guard) ref.current = null; };
}
export function allowLeaving(ref: LeaveGuardRef) { return ref.current?.() ?? true; }

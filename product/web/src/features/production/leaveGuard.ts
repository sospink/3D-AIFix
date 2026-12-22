export interface LeaveGuardRef {
  current: (() => boolean) | null;
  ask?: (resume: () => void) => void;
}
/** A departing screen cannot clear a newer screen's registration. */
export function registerLeaveGuard(ref: LeaveGuardRef, guard: () => boolean) {
  ref.current = guard;
  return () => { if (ref.current === guard) ref.current = null; };
}
export function allowLeaving(ref: LeaveGuardRef) { return ref.current?.() ?? true; }

export function afterLeaveApproval(ref: LeaveGuardRef, action: () => void) {
  if (allowLeaving(ref)) action();
  else requestLeaveApproval(ref, action);
}

export function requestLeaveApproval(ref: LeaveGuardRef, action: () => void) {
  const original = ref.current;
  ref.ask?.(() => {
    if (ref.current === original) action();
  });
}

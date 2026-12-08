export type NativeBootState = 'loading' | 'ready' | 'failed';
interface NativeDocument { querySelector(selector: string): { textContent: string | null } | null; }

/** Read official bootstrap/AppFrame markers without mutating the native UI. */
export function inspectNativeBoot(document: NativeDocument): NativeBootState {
  const boot = document.querySelector('[data-dsh-boot]');
  if (boot) return boot.textContent?.includes('Failed to load plugins') ? 'failed' : 'loading';
  // The injection-table __DSH_BOOT_READY__ promise precedes plugin activation.
  // Only the original mounted application frame proves client boot completed.
  return document.querySelector('[data-shell-bottom]') && document.querySelector('[data-shell-overlay]')
    && document.querySelector('[data-reform-console-ready="true"]') ? 'ready' : 'loading';
}

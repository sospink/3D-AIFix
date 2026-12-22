import { createContext, useContext, type ReactNode } from 'react';
import { getPlatformStatus, type PlatformStatus } from '../../shared/api/platform';
import { useRefresh, useRemote } from '../production/ui';

interface PlatformSnapshot {
  data: PlatformStatus | null;
  error: unknown;
}

export const PlatformStatusContext = createContext<PlatformSnapshot>({ data: null, error: null });

/** Keep the navigation indicator and every generation control on the same server-selected mode. */
export function PlatformStatusProvider({ children }: { children: ReactNode }) {
  const status = useRemote('platform', getPlatformStatus);
  useRefresh(status.reload, true, 15000);
  return <PlatformStatusContext.Provider value={status}>{children}</PlatformStatusContext.Provider>;
}

export function usePlatformStatus() {
  const { data, error } = useContext(PlatformStatusContext);
  return { data, error, preset: data?.presetMode === true, ready: !!data && !error };
}

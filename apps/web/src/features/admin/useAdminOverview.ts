import { useEffect, useState } from 'react';
import { liveApi, apiMessage } from '../production/api';
import { ApiClientError } from '../../shared/api/client';
import type { AdminOverview } from './adminTypes';

export function useAdminOverview(username: string, days: 7 | 30) {
  const key = `${username}|${days}`;
  const [snapshot, setSnapshot] = useState<{ key: string; data: AdminOverview } | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let stopped = false, permitted = true;
    let active: AbortController | null = null;
    const load = async () => {
      if (stopped || active || !permitted) return;
      active = new AbortController();
      const request = active;
      setLoading(true);
      try {
        const data = await liveApi.adminOverview(days, request.signal);
        if (stopped || request.signal.aborted) return;
        if (data.days !== days || data.scope !== 'API_HOST') throw new Error('监控数据范围不一致');
        setSnapshot({ key, data }); setError(null);
      } catch (cause) {
        if (!stopped && !request.signal.aborted) {
          setError({ key, message: apiMessage(cause) });
          if (cause instanceof ApiClientError && [401, 403].includes(cause.status)) {
            permitted = false; setSnapshot(null);
          }
        }
      } finally {
        if (!stopped) setLoading(false);
        if (active === request) active = null;
      }
    };
    void load();
    const visible = () => { if (document.visibilityState === 'visible') void load(); };
    const interval = window.setInterval(visible, 15000);
    document.addEventListener('visibilitychange', visible);
    return () => {
      stopped = true; active?.abort(); window.clearInterval(interval);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [key, days, revision]);
  return { data: snapshot?.key === key ? snapshot.data : null, error: error?.key === key ? error.message : '',
    loading, refresh: () => setRevision(value => value + 1) };
}

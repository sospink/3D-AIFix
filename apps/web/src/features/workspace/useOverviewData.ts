import { useEffect, useState } from 'react';
import { apiMessage, liveApi } from '../production/api';
import { ApiClientError } from '../../shared/api/client';
import type { ProjectOverview, OverviewPeriod } from './overviewTypes';

/** One current-project aggregate, with cancellation and non-overlapping visible-page refreshes. */
export function useOverviewData(projectId: string, days: OverviewPeriod, scope: string) {
  const key = `${projectId}|${days}|${scope}`;
  const [snapshot, setSnapshot] = useState<{ key: string; data: ProjectOverview } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision(value => value + 1);
  useEffect(() => {
    let stopped = false;
    let polling = true;
    let active: AbortController | null = null;
    const load = async () => {
      if (stopped || active) return;
      const request = new AbortController();
      active = request; setLoading(true);
      try {
        const value = await liveApi.projectOverview(projectId, days, request.signal);
        if (stopped || request.signal.aborted) return;
        if (value.projectId !== projectId || value.days !== days) throw new Error('概览数据范围不一致，请重新加载');
        setSnapshot({ key, data: value }); setFailure(null);
      } catch (error) {
        if (!stopped && !request.signal.aborted) {
          setFailure({ key, message: apiMessage(error) });
          if (error instanceof ApiClientError && [401, 403, 404].includes(error.status)) {
            polling = false;
            setSnapshot(null);
          }
        }
      } finally {
        if (!stopped) setLoading(false);
        if (active === request) active = null;
      }
    };
    void load();
    const timer = window.setInterval(() => { if (polling && document.visibilityState === 'visible') void load(); }, 15000);
    const visible = () => { if (polling && document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', visible);
    return () => {
      stopped = true; active?.abort(); window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [key, revision, projectId, days]);
  return { data: snapshot?.key === key ? snapshot.data : null, error: failure?.key === key ? failure.message : '', loading, reload };
}

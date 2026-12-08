import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { liveApi, apiMessage } from '../production/api';
import type { ProjectRole } from '../production/types';
import { DOWNLOAD_CATEGORIES, DOWNLOAD_LABELS, downloadDeniedMessage, downloadEffective, downloadPolicyCacheKey, type DownloadCategory, type DownloadPolicy } from '../../domain/downloadPolicy';
import { ErrorState, Notice } from '../production/ui';
import { ApiClientError, isServiceUnavailable } from '../../shared/api/client';

interface Access {
  policy: DownloadPolicy | null; ready: boolean; loading: boolean; error: unknown;
  projectId: string; cacheKey: string; allowed: (category: DownloadCategory) => boolean;
  reason: (category: DownloadCategory) => string; reload: () => Promise<void>;
}
const fallback: Access = { policy: null, ready: false, loading: true, error: null, projectId: '', cacheKey: 'unavailable',
  allowed: () => false, reason: () => '正在核对项目文件访问策略。', reload: async () => {} };
export const DownloadPolicyContext = createContext<Access>(fallback);
export function notifyDownloadPolicyChanged(projectId: string) {
  window.dispatchEvent(new CustomEvent('aifix:download-policy-changed', { detail: { projectId } }));
}
export function DownloadPolicyProvider({ projectId, username, globalRole, projectRole, children }: {
  projectId: string; username: string; globalRole: string; projectRole?: ProjectRole; children: ReactNode;
}) {
  const scope = `${encodeURIComponent(username)}|${globalRole}|${projectId}|${projectRole ?? ''}`;
  const [state, setState] = useState<{ scope: string; policy: DownloadPolicy | null; error: unknown; loading: boolean }>({ scope, policy: null, error: null, loading: !!projectId });
  const request = useRef<AbortController | null>(null);
  const automaticReadStopped = useRef(false);
  const reload = useCallback(async (clear = false) => {
    if (!clear && automaticReadStopped.current) return;
    if (clear) automaticReadStopped.current = false;
    request.current?.abort();
    if (!projectId) { setState({ scope, policy: null, error: null, loading: false }); return; }
    const controller = new AbortController(); request.current = controller;
    setState(previous => ({ scope, policy: !clear && previous.scope === scope ? previous.policy : null, error: previous.scope === scope ? previous.error : null, loading: true }));
    try {
      const policy = await liveApi.downloadPolicy(projectId, controller.signal);
      if (!controller.signal.aborted) { automaticReadStopped.current = false; setState({ scope, policy, error: null, loading: false }); }
    } catch (error) {
      if (!controller.signal.aborted) {
        if (error instanceof ApiClientError && [401, 403, 404, 429].includes(error.status)) automaticReadStopped.current = true;
        setState({ scope, policy: null, error, loading: false });
      }
    }
  }, [projectId, scope]);
  useEffect(() => {
    void reload(true);
    const changed = (event: Event) => {
      if ((event as CustomEvent<{ projectId?: string }>).detail?.projectId === projectId) void reload(true);
    };
    const visible = () => { if (document.visibilityState === 'visible') void reload(); };
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') void reload(); }, 15000);
    window.addEventListener('aifix:download-policy-changed', changed); document.addEventListener('visibilitychange', visible);
    return () => { request.current?.abort(); window.clearInterval(interval); window.removeEventListener('aifix:download-policy-changed', changed); document.removeEventListener('visibilitychange', visible); };
  }, [projectId, reload]);
  const current = state.scope === scope ? state : { policy: null, error: null, loading: !!projectId };
  const policy = current.policy && !current.error && current.policy.projectId === projectId ? current.policy : null;
  const effective = policy?.effective ?? downloadEffective(false);
  const value = useMemo<Access>(() => ({ policy, projectId, ready: !!policy, loading: current.loading, error: current.error,
    cacheKey: downloadPolicyCacheKey(scope, policy), allowed: category => !!policy && effective[category] === true,
    reason: category => current.error ? '文件访问策略读取失败，暂不加载文件。请点击上方重试。' : !policy ? '正在核对项目文件访问策略。' : downloadDeniedMessage(category),
    reload: () => reload(true),
  }), [policy, projectId, scope, current.loading, current.error, reload]);
  return <DownloadPolicyContext.Provider value={value}>{children}</DownloadPolicyContext.Provider>;
}
export function useDownloadAccess() { return useContext(DownloadPolicyContext); }
/** Keep mounted page state, while one recovery view replaces overlapping service errors. */
export function ProjectServiceBoundary({ enabled, error, retry, children }: {
  enabled: boolean; error: unknown; retry: () => Promise<unknown>; children: ReactNode;
}) {
  const access = useDownloadAccess();
  const failure = isServiceUnavailable(error) ? error : enabled && isServiceUnavailable(access.error) ? access.error : null;
  return <>
    {failure && <ErrorState error={failure} retry={async () => {
      await Promise.all([retry(), enabled ? access.reload() : Promise.resolve()]);
    }} />}
    <div className="project-service-content" hidden={!!failure}>{children}</div>
  </>;
}
export function DownloadPolicyNotice() {
  const access = useDownloadAccess();
  if (!access.projectId) return null;
  if (access.error) return <div className="shrink-0 px-4 py-2"><Notice>文件访问策略读取失败：{apiMessage(access.error)} <button type="button" onClick={() => void access.reload()} className="live-text-button">重新核对策略</button></Notice></div>;
  if (!access.ready) return <p role="status" className="shrink-0 px-4 py-2 text-[12px] text-text-muted">正在核对项目文件访问策略…</p>;
  const denied = DOWNLOAD_CATEGORIES.filter(category => !access.allowed(category));
  return denied.length ? <p role="status" className="shrink-0 px-4 py-2 text-[12px] text-text-secondary">当前角色限制读取：{denied.map(category => DOWNLOAD_LABELS[category]).join('、')}。文件字节受限时对应预览也不可用；已经送达浏览器的内容无法收回。</p> : null;
}

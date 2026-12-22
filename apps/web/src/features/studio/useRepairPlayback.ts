import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { liveApi } from '../production/api';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';
import type { AssetVersion, Job } from '../production/types';
import { playbackResult, playbackSources, type PlaybackRequest } from './repairPlaybackData';

interface Inputs {
  input?: AssetVersion;
  versions: AssetVersion[];
  candidate?: AssetVersion;
  jobs: Job[];
  refresh: () => void;
  onFinish: (id: string) => void;
  notify: (reason: string) => void;
}

export function useRepairPlayback({ input, versions, candidate, jobs, refresh, onFinish, notify }: Inputs) {
  const [request, setRequest] = useState<PlaybackRequest>();
  const [snapshot, setSnapshot] = useState<Job>();
  const reduced = useReducedMotion();
  const files = useDownloadAccess();
  const canRead =
    files.ready && files.allowed('SOURCE') && files.allowed('WORKING') && files.allowed('CANDIDATE');
  const sources = canRead ? playbackSources(input, versions) : undefined;
  const scope = files.cacheKey;
  const subject = request && versions.find((v) => v.taskId === request.taskId && v.kind === 'CANDIDATE');
  const output = request && playbackResult(subject, request.taskId, request.inputId);
  const bound = request && request.scope === scope && request.inputId === input?.id && sources;
  const job = jobs.find((job) => job.id === request?.taskId);
  const live = request?.mode === 'live';
  const tracked =
    snapshot?.id === request?.taskId && (!job || ['RUNNING', 'QUEUED'].includes(job.status)) ? snapshot : job;
  const updated = useRef({ refresh, notify });
  updated.current = { refresh, notify };

  useEffect(() => {
    if (!request) return;
    if (
      !bound ||
      (job?.inputVersionId && job.inputVersionId !== request.inputId) ||
      ['FAILED', 'CANCELLED', 'CANCEL_REQUESTED'].includes(tracked?.status ?? '')
    ) {
      setRequest(undefined);
      if (tracked?.status === 'FAILED') updated.current.notify('修复未完成，请查看执行记录。');
      return;
    }
    if (subject && !output) {
      setRequest(undefined);
      updated.current.notify('当前候选不支持过程回放，请查看修复对比。');
      onFinish(subject.id);
    }
  }, [request, !!bound, job?.inputVersionId, tracked?.status, subject?.id, !!output]);

  useEffect(() => {
    if (!request || !live || !bound || output) return;
    let closed = false,
      timer = 0;
    const controller = new AbortController();
    const next = async () => {
      try {
        if (!document.hidden) {
          const item = await liveApi.job(request.taskId, controller.signal);
          if (closed) return;
          if (
            item.id !== request.taskId ||
            item.inputVersionId !== request.inputId ||
            item.type !== 'REPAIR_MODEL'
          ) {
            setRequest(undefined);
            return;
          }
          setSnapshot(item);
          if (!['RUNNING', 'QUEUED'].includes(item.status)) {
            updated.current.refresh();
            return;
          }
        }
      } catch {
        if (closed) return;
        setRequest(undefined);
        updated.current.refresh();
        updated.current.notify('无法读取当前任务，已退出动画，请在执行记录中核对状态。');
        return;
      }
      if (!closed) timer = window.setTimeout(next, 550);
    };
    void next();
    return () => {
      closed = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [request, live, !!bound, !!output]);

  function watch(taskId: string, automatic = false) {
    if (!input || !sources || !taskId || (automatic && reduced)) return;
    setSnapshot(undefined);
    setRequest({ scope, taskId, inputId: input.id, mode: 'live' });
  }
  function close() {
    setRequest(undefined);
    if (live && output && subject) onFinish(subject.id);
  }
  const replayId = candidate?.taskId;
  return {
    watch: sources ? watch : undefined,
    replay:
      sources && input && replayId && playbackResult(candidate, replayId, input.id)
        ? () => setRequest({ scope, taskId: replayId, inputId: input.id, mode: 'replay' })
        : undefined,
    player: bound && request ? { request, sources: bound, output, task: tracked, close } : undefined,
  };
}
export type RepairPlayerBinding = NonNullable<ReturnType<typeof useRepairPlayback>['player']>;

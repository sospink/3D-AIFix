import { useEffect, useRef, useState } from 'react';
import { apiMessage, liveApi } from '../production/api';
import { useRefresh, useRemote } from '../production/ui';
import type { Job, RepairPlan } from '../production/types';
import { createSuggestedPlan, guidedParameters, recognize, reviseSuggestion, selectionSummary, suggestedSelections, type RepairSuggestion } from './guidedRepair';
import type { ContextSelection } from './contextTypes';
import { isServiceUnavailable } from '../../shared/api/client';

interface Options {
  jobs: Job[];
  username: string;
  asset: string; version?: string; canWrite: boolean; revision?: number; blocked: boolean;
  onPlan: (id: string) => void; onRun: (job: Job) => void;
}
export function useGuidedRepair({ asset, username, version, canWrite, revision, jobs, blocked, onPlan, onRun }: Options) {
  const [refresh, recheck] = useState(0);
  const intentKey = `aifix-recognize:${username}:${asset}`;
  const [intent, setIntent] = useState(() => { try { return sessionStorage.getItem(intentKey) === 'waiting'; } catch { return false; } });
  const scope = `${username}/${asset}/${version ?? ''}/${canWrite}`;
  const [record, setRecord] = useState<{ scope: string; value: RepairSuggestion | null }>();
  const [readError, setReadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [request, setRequest] = useState('');
  const [needsReceipt, setNeedsReceipt] = useState(false);
  const lock = useRef(false);
  const currentScope = useRef(scope); currentScope.current = scope;
  const [edits, setEdits] = useState<Record<string, ContextSelection['role']>>({});
  const [goalEdit, setGoal] = useState<string | null>(null);
  const suggestion = record?.scope === scope ? record.value : null;
  const [issued, setIssued] = useState<{ scope: string; id: string } | null>(null);
  const planId = issued?.scope === scope ? issued.id : suggestion?.planId;
  const plan = useRemote<RepairPlan | null>(`${scope}/${planId ?? ''}`, () => planId ? liveApi.getPlan(planId) : Promise.resolve(null));
  const linkedPlan = plan.data?.assetVersionId === version ? plan.data : null;
  const repairJob = linkedPlan?.repairTaskId ? jobs.find(job => job.id === linkedPlan.repairTaskId) : undefined;
  const repairFailed = repairJob?.status === 'FAILED' || repairJob?.status === 'CANCELLED';
  const planning = !!planId && (plan.loading || ['GENERATING', 'QUEUED', 'RUNNING'].includes(linkedPlan?.status ?? ''));
  useRefresh(plan.reload, !!planId && ['GENERATING', 'QUEUED', 'RUNNING'].includes(linkedPlan?.status ?? ''), 1800);
  useEffect(() => {
    const controller = new AbortController();
    setRecord(undefined); setReadError(''); setActionError(''); setEdits({}); setGoal(null); setIssued(null);
    if (version) recognize(asset, version, canWrite && intent, controller.signal)
      .then(value => { if (!controller.signal.aborted) {
        setRecord({ scope, value }); setNeedsReceipt(false); if (value && intent) {
          try { sessionStorage.removeItem(intentKey); } catch { /* optional tab recovery */ }
          setIntent(false);
        }
      } })
      .catch(error => { if (!controller.signal.aborted) setReadError(apiMessage(error)); });
    return () => controller.abort();
  }, [scope, refresh, intent]);
  const frozen = linkedPlan?.contextSnapshot?.selectionContext.selections;
  const selections = suggestion ? suggestedSelections({ ...suggestion, appliedSelections: frozen ?? suggestion.appliedSelections }, edits) : [];
  const customized = selections.some((selection, index) => selection.role !== suggestion?.items[index]?.role);
  const rangeSummary = customized ? selectionSummary(selections) : suggestion?.summary ?? '';
  const goal = goalEdit ?? linkedPlan?.goal ?? (customized ? `${rangeSummary}保留已扫描到的有效表面和指定开口，完成后检查新增补片。` : suggestion?.goal ?? '');
  const occupied = blocked || !!request || planning || needsReceipt;
  const stale = linkedPlan && revision !== undefined && linkedPlan.contextRevision !== undefined && linkedPlan.contextRevision !== revision;
  const edited = goalEdit !== null || Object.keys(edits).length > 0;
  async function act(kind: string, fn: () => Promise<void>) {
    if (!canWrite || occupied || lock.current) return;
    lock.current = true; setRequest(kind); setActionError('');
    try { await fn(); } catch (error) {
      if (currentScope.current === scope) {
        if (isServiceUnavailable(error)) {
          setNeedsReceipt(true);
          setActionError('连接中断，提交结果待核对。请重新读取识别结果，查看已保存的方案或任务。');
        } else setActionError(apiMessage(error));
      }
    }
    finally { lock.current = false; setRequest(''); }
  }
  return {
    suggestion, selections, rangeSummary, goal, setGoal, edited, stale, plan: linkedPlan, repairFailed, repairJob, planning, request, planId, canWrite, occupied,
    loading: !!version && record?.scope !== scope && !readError,
    error: actionError || readError || (plan.error ? apiMessage(plan.error) : ''),
    intent, start: () => {
      if (!canWrite) return;
      try { sessionStorage.setItem(intentKey,'waiting'); } catch { /* optional tab recovery */ }
      setIntent(true); if (intent) recheck(n=>n+1);
    },
    retry: () => { plan.reload(); recheck(n => n + 1); },
    revise: () => act('revise', async () => {
      if (!version || !planId) return;
      const updated = await reviseSuggestion(asset, version, planId);
      if (currentScope.current !== scope) return;
      setRecord({ scope, value: updated }); setIssued(null); setGoal(null); setEdits({});
    }),
    setRole: (id: string, role: ContextSelection['role']) => setEdits(prev => ({ ...prev, [id]: role })),
    generate: () => act('generate', async () => {
      if (!suggestion || !goal.trim()) return;
      const next = await createSuggestedPlan(asset, suggestion, goal.trim(), selections);
      if (currentScope.current !== scope) return;
      setRecord({ scope, value: { ...suggestion, appliedSelections: selections, goal: goal.trim() } });
      setIssued({ scope, id: next.planId || next.id }); setEdits({}); setGoal(null); plan.reload(); onPlan(next.planId || next.id);
    }),
    execute: () => act('execute', async () => {
      const parameters = guidedParameters(linkedPlan);
      if (!linkedPlan || edited || stale || !parameters || linkedPlan.repairTaskId || !['DRAFT', 'DRAFT_REQUIRES_REVIEW'].includes(linkedPlan.status)) return;
      const job = await liveApi.approve(linkedPlan.id, parameters);
      if (currentScope.current === scope) { plan.reload(); onRun(job); }
    }),
  };
}
export type GuidedRepair = ReturnType<typeof useGuidedRepair>;

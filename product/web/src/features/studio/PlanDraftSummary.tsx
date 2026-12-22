import { planSummary } from '../../domain/planSummary';
import type { PlanDraft } from '../production/types';

export function PlanDraftSummary({ draft, boundaryId, stale, status, onOpenTrace }: {
  draft: PlanDraft; boundaryId?: string; stale: boolean; status?: string; onOpenTrace?: () => void;
}) {
  const summary = planSummary(draft, boundaryId, stale, status);
  return <>
    <dl className="flex flex-col gap-2 text-[12px] leading-relaxed">
      <div className="flex gap-sm"><dt className="shrink-0 text-[#929CA5]">{draft.strategy === 'topology_cleanup_v1' ? '处理范围' : '目标边界'}</dt><dd className="text-[#BBC0C5] break-words">{summary.boundary}</dd></div>
      <div><dt className="text-[#929CA5] mb-1">方法依据</dt><dd className="font-body text-[12.5px] text-[#BBC0C5] whitespace-pre-wrap break-words">{summary.basis}</dd></div>
      <div><dt className="text-[#929CA5] mb-1">适用假设与风险</dt><dd>{summary.assumptions.length ? <ul className="list-disc pl-md text-[#BBC0C5]">{summary.assumptions.map((assumption, index) =>
        <li key={index} className="mt-1 break-words">{assumption}</li>)}</ul> : <span className="text-warning">未列出适用假设，请先人工核对。</span>}</dd></div>
      <div className="border-t border-[#2B3136] pt-2"><dt className="text-[#929CA5] mb-1">下一步</dt><dd className="text-[#BBC0C5]">{summary.next}</dd></div>
    </dl>
    <details className="text-[11.5px] text-[#929CA5]"><summary className="cursor-pointer py-1">查看完整方案原文</summary>
      <pre className="mt-1 max-h-[360px] overflow-y-auto whitespace-pre-wrap break-words font-body text-[12px] leading-relaxed">{summary.original || '未提供原文。'}</pre></details>
    {onOpenTrace && <button type="button" onClick={onOpenTrace} className="self-start text-[11.5px] text-primary hover:underline">查看本次规划轨迹</button>}
  </>;
}

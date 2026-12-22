import type { AppliedTemplate, RepairTemplateSnapshot } from '../production/types';
export interface StudioTemplateBinding {
  applied: AppliedTemplate | null; snapshot?: RepairTemplateSnapshot | null;
  readOnly: boolean; busy: boolean; canSave: boolean;
  onApply: () => void; onSave: () => void; onClear: () => void;
}
/** Small actions in the existing goal section; actual selection/editor remain native modal flows. */
export function StudioTemplateControls({ binding: b }: { binding: StudioTemplateBinding }) {
  return <div className="flex flex-col gap-1.5">
    {!b.readOnly && <div className="flex flex-wrap items-center gap-3"><button type="button" disabled={b.busy} onClick={b.onApply} className="text-[11.5px] text-primary hover:underline disabled:opacity-40">应用模板</button><button type="button" disabled={b.busy || !b.canSave} onClick={b.onSave} className="text-[11.5px] text-text-secondary hover:text-text-primary disabled:opacity-40">保存为模板</button></div>}
    {b.applied && !b.readOnly && <div className="flex flex-wrap justify-between gap-2 text-[11px]"><span className="text-text-muted">基于模板：{b.applied.name} · r{b.applied.revision} · 目标仍可编辑</span><button type="button" disabled={b.busy} className="text-primary hover:underline disabled:opacity-40" onClick={b.onClear}>清除模板引用</button></div>}
    {b.snapshot && <p className="text-[11px] text-text-muted">当时方案模板：{b.snapshot.name} · r{b.snapshot.revision}（不可变快照{b.readOnly ? '，不可据此直接重新执行' : ''}）</p>}
  </div>;
}

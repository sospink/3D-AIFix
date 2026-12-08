import { parameterRows, readPath, type RepairOption } from './parameterEvidence';

function format(value:unknown):string {
  if (Array.isArray(value)) return value.map(format).join('、');
  if (typeof value === 'boolean') return value ? '开启' : '关闭';
  return String(value ?? '未记录');
}
export function RepairParameterEvidence({ parameters, options, strategy, approved = false, modelPlanned = false }: {
  parameters?: Record<string,unknown> | null; options?: RepairOption[]; strategy?: string; approved?: boolean; modelPlanned?: boolean;
}) {
  const rows = parameterRows(parameters ?? {});
  if (!rows.length) return null;
  const optionsForMethod = Array.isArray(options) ? options.filter(opt=>opt.strategy === strategy) : [];
  return <section aria-label="高级修复参数" className="rounded-md border border-border-subtle bg-surface p-sm text-[12px] space-y-2">
    <h3 className="text-text-primary font-semibold">{approved ? '本次执行参数' : '高级修复参数'}</h3>
    <p className="text-text-muted">{approved ? '来自已批准的执行记录' : modelPlanned ? '来自当前方案草案，确认后按以下数值执行' : '来自当前版本的方案记录'}</p>
    {[...new Set(optionsForMethod.map(option => option.reason).filter(Boolean))].map(reason => <p key={reason} className="text-text-secondary">{reason}</p>)}
    {rows.map(row => {
      const matched = optionsForMethod.find(opt => JSON.stringify(readPath(opt.parameters,row.path)) === JSON.stringify(row.value));
      const bound = (matched ?? optionsForMethod[0])?.parameterBounds?.[row.path];
      const source = bound ? (approved ? '已批准 · Worker 实测范围' : '模型在实测范围内选取') : matched ? '实测候选 · 固定约束' : approved ? '已批准参数' : '草案记录值';
      return <div key={row.path} className="border-t border-border-subtle pt-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2"><span className="text-text-primary">{row.name}</span>
          <strong className="font-technical text-primary break-all">{format(row.value)} <small>{row.unit}</small></strong></div>
        <p className="text-text-muted">{source}{bound && ` · ${bound.min}–${bound.max} ${row.unit}`}</p><p>{row.meaning}</p>
      </div>;
    })}
  </section>;
}

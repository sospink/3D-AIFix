import { describeTaskFailure } from '../../domain/taskFailures';
export function TaskFailureNotice({ code, title, onRecover, recoveryLabel }: {
  code?: string | null; title?: string; onRecover?: () => void; recoveryLabel?: string;
}) {
  const failure=describeTaskFailure(code);
  return <section role="alert" className="rounded-sm border border-error/35 bg-error/5 p-sm text-[12px] leading-relaxed">
    <p className="font-medium text-error">{title ? `${title}：` : ''}{failure.title}</p>
    <p className="mt-1 text-text-secondary">{failure.advice}</p>
    {onRecover && <button type="button" className="mt-2 text-primary hover:underline" onClick={onRecover}>{recoveryLabel ?? failure.recoveryLabel}</button>}
    {failure.code&&<details className="mt-2 text-text-muted"><summary className="cursor-pointer">查看错误代码</summary><code className="mt-1 block break-all font-technical text-[11px]">{failure.code}</code></details>}
  </section>;
}

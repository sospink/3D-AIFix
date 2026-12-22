import { StudioSelect } from '../../components/StudioSelect';
import { Notice } from '../production/ui';
import type { AssemblyOptions } from './workingVersionApi';

export interface AssemblyBinding {
  builtinReference?: boolean;
  fragments: AssemblyOptions['fragments'];
  selected: string;
  choose: (fragmentAssetId: string) => void;
  submit: () => void;
  reload: () => void;
  busy: boolean;
  blocked: boolean;
  error?: string;
}

export function PresetAssemblyPanel({ binding: b }: { binding: AssemblyBinding }) {
  if (b.builtinReference) return <section aria-label="前臂参考" className="flex flex-col gap-3 text-[12px] text-text-secondary">
    <div className="rounded-md border border-border-subtle bg-surface p-sm space-y-2">
      <h3 className="text-[14px] font-semibold text-text-primary">右前臂缺失</h3>
      <p>正面看，缺口在画面左侧。已匹配这尊陶俑的前臂实扫参考，无需再上传分件。</p>
      <p className="text-text-muted">识别时按预置位置试拼，确认方案后再补缝并生成修复结果。</p>
    </div>
    <button type="button" className="live-btn primary" disabled={b.busy || b.blocked} aria-busy={b.busy} onClick={b.submit}>
      {b.busy ? '正在匹配前臂参考…' : 'Agent 识别并补全'}
    </button>
    {b.error && <Notice>{b.error}</Notice>}
  </section>;
  const selected = b.fragments.some(item => item.assetId === b.selected);
  return <section aria-label="断臂配准" className="rounded-md border border-border-subtle bg-surface p-sm flex flex-col gap-2 text-[12px] text-text-secondary">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-[14px] font-semibold text-text-primary">右臂归位</h3>
      <button type="button" disabled={b.busy} onClick={b.reload} className="live-text-button">刷新分件</button>
    </div>
    <p>选定右前臂后载入拼合网格，保留原始扫描。</p>
    {b.fragments.length ? <>
      <StudioSelect aria-label="右前臂扫描件" placeholder="选择匹配的扫描件"
        value={b.selected} onValueChange={b.choose} disabled={b.busy || b.blocked}
        options={b.fragments.map(item => ({ value: item.assetId, label: item.name }))} />
      <button type="button" className="live-btn primary" aria-busy={b.busy}
        disabled={b.busy || b.blocked || !selected} onClick={b.submit}>
        {b.busy ? '正在载入配准网格…' : '使用预置配准'}
      </button>
    </> : <p className="text-warning">未找到匹配分件。请先在本项目导入右前臂扫描件，再刷新分件。</p>}
    {b.error && <Notice>{b.error}</Notice>}
  </section>;
}

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { getPlatformStatus, type PlatformStatus } from '../../shared/api/platform';

export function PlatformConnection() {
  const [status, setStatus] = useState<PlatformStatus | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    const refresh = () => getPlatformStatus(controller.signal).then((value) => {
      if (live) setStatus(value);
    }).catch(() => { if (live) setStatus(null); });
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    return () => { live = false; controller.abort(); window.clearInterval(timer); };
  }, []);
  const ready = status && [status.api, status.database, status.storage, status.worker].every((value) => value === 'UP');
  const labels = { UP: '已连接', DOWN: '连接失败', NOT_CONFIGURED: '未配置', NOT_CONNECTED: '未连接' };
  return <>
    <button type="button" data-testid="platform-connection" aria-label="查看平台连接状态"
      title={ready ? '基础服务已连接' : status ? '部分基础服务待连接' : '基础服务未连接'} onClick={() => setOpen(true)}
      className="platform-connection-trigger">
      <span aria-hidden="true" className={`platform-connection-dot${ready ? ' is-ready' : ''}`} />
    </button>
    {open && <div role="dialog" aria-modal="true" aria-label="平台连接状态" className="fixed inset-0 z-[100] flex items-start justify-end p-lg bg-black/40" onClick={() => setOpen(false)}>
      <section className="w-[340px] max-w-full mt-12 p-lg rounded-lg border border-border-subtle bg-surface shadow-xl" onClick={(event) => event.stopPropagation()}>
        <header className="flex items-center justify-between mb-md"><h2 className="text-heading">平台连接</h2><button onClick={() => setOpen(false)} aria-label="关闭连接状态"><X size={18} /></button></header>
        {([['业务服务', status?.api], ['数据存储', status?.database], ['文件存储', status?.storage], ['任务执行', status?.worker]] as const).map(([name, value]) =>
          <div key={name} className="flex justify-between py-sm border-b border-border-subtle text-body"><span>{name}</span><span className={value === 'UP' ? 'text-success' : 'text-warning'}>{value ? labels[value] : '未连接'}</span></div>)}
        <p className="mt-md text-caption text-text-secondary">文件分析、方案与修复进度以对应资产和任务记录为准。</p>
      </section>
    </div>}
  </>;
}

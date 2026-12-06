import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bot, RefreshCw } from 'lucide-react';
import { apiMessage, liveApi } from '../production/api';
import type { Project, Session } from '../production/types';
import { nativeConsolePath } from './consoleEntry';
import { inspectNativeBoot } from './nativeBoot';

interface Props { project: Project; session: Session; onBack: () => void; }

/** The native Harness application owns conversation and tool presentation. */
export function HarnessConsolePage({ project, session, onBack }: Props) {
  const [retry, setRetry] = useState(0);
  const [entry, setEntry] = useState('');
  const [state, setState] = useState<'checking' | 'loading' | 'ready' | 'unavailable' | 'failed'>('checking');
  const [reason, setReason] = useState('');
  const frame = useRef<HTMLIFrameElement>(null);
  const stopObserving = useRef<() => void>(() => undefined);
  const allowed = session.authenticated && session.role === 'ADMIN';
  useEffect(() => () => stopObserving.current(), [entry, retry, allowed]);
  const observeNativeBoot = () => {
    stopObserving.current();
    setState('loading'); setReason('');
    try {
      const document = frame.current?.contentDocument;
      if (!document?.documentElement) throw new Error('无法读取原生页面状态，请检查平台同源代理。');
      let expired = false;
      const inspect = () => {
        const boot = inspectNativeBoot(document);
        if (boot === 'ready') { setState('ready'); setReason(''); }
        else if (boot === 'failed') { setState('failed'); setReason('原生客户端插件启动失败。下方保留官方错误详情，请检查受控配置的插件依赖后重新连接。'); }
        else if (!expired) setState('loading');
      };
      const observer = new MutationObserver(inspect);
      observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
      const timer = window.setTimeout(() => {
        expired = true;
        if (inspectNativeBoot(document) === 'loading') {
          setState('failed'); setReason('原生客户端启动超过 30 秒，尚未检测到完整应用界面。请检查下方官方页面和服务日志。');
        }
      }, 30000);
      stopObserving.current = () => { observer.disconnect(); window.clearTimeout(timer); };
      inspect();
    } catch (error) { setState('failed'); setReason(apiMessage(error)); }
  };
  useEffect(() => {
    if (!allowed) return;
    const abort = new AbortController();
    setEntry(''); setReason(''); setState('checking');
    void (async () => {
      try {
        const status = await liveApi.agentConsoleStatus(project.id, abort.signal);
        if (abort.signal.aborted) return;
        if (!status.enabled || !status.available) {
          setState('unavailable');
          setReason(({ NOT_CONFIGURED: '尚未启用原生运行台，请先完成本机服务配置。',
            NOT_CONNECTED: '原生运行台尚未连接，请启动服务后重新检查。',
            STARTING: '原生运行台正在启动，请稍后重新连接。',
            UNEXPECTED_PROFILE: '检测到的服务不是本项目的受限只读配置，已阻止载入。',
          } as Record<string, string>)[status.reason ?? ''] || '原生 Harness 服务尚未就绪，请启动服务后重新检查。');
          return;
        }
        nativeConsolePath(status, project.id, window.location.origin);
        const launched = await liveApi.launchAgentConsole(project.id, abort.signal);
        if (abort.signal.aborted) return;
        setEntry(nativeConsolePath(launched, project.id, window.location.origin)); setState('loading');
      } catch (error) {
        if (!abort.signal.aborted) { setReason(apiMessage(error)); setState('failed'); }
      }
    })();
    return () => abort.abort();
  }, [allowed, project.id, retry]);
  const statusText = state === 'checking' ? '正在检查原生服务' : state === 'loading' ? '正在启动原生客户端' :
    state === 'ready' ? '原生界面就绪 · 只读' : state === 'unavailable' ? '原生服务未就绪' : '原生客户端未就绪';
  return <section className="flex flex-1 min-h-0 flex-col bg-[#111416]" aria-label="Agent 运行台">
    <header className="shrink-0 px-5 py-3 border-b border-[#30363B] flex flex-wrap items-center gap-3">
      <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-[12px] text-[#BBC0C5] hover:text-[#F0EEE9]"><ArrowLeft size={15} />返回工作台</button>
      <div className="h-4 w-px bg-[#343A3F]" />
      <Bot size={18} className="text-[#EDB263]" />
      <div className="min-w-0 flex-1"><h1 className="text-[14px] font-medium text-[#F0EEE9]">Agent 运行台</h1><p className="text-[11px] text-[#929CA5] truncate">授权上下文：{project.name} · 管理员全局诊断，非项目隔离视图</p></div>
      {allowed && <><span role="status" className="text-[11px] text-[#929CA5]">{statusText}</span><button type="button" disabled={state === 'checking'} onClick={() => setRetry(value => value + 1)} className="inline-flex items-center gap-1.5 text-[12px] text-[#EDB263] disabled:opacity-40"><RefreshCw size={13} />重新连接</button></>}
    </header>
    {allowed && entry && reason && <p role="alert" className="shrink-0 px-5 py-2 border-b border-[#704844] bg-[#2B2020] text-[#F28F85] text-[12px] leading-relaxed">{reason}</p>}
    {!allowed ? <div role="alert" className="m-auto p-8 text-center text-[13px] text-[#BBC0C5]">仅管理员可查看原生 Agent 全局诊断。</div> :
      entry ? <iframe ref={frame} key={`${project.id}-${retry}`} src={entry} title="DeepSeek Harness 原生只读运行台" className="flex-1 min-h-0 w-full border-0 bg-[#111416]" sandbox="allow-scripts allow-same-origin" referrerPolicy="same-origin" onLoad={observeNativeBoot} onError={() => { stopObserving.current(); setState('failed'); setReason('原生页面未能载入，请重新检查服务。'); }} /> :
        <div className="m-auto max-w-lg p-8 text-center"><Bot size={28} className="mx-auto mb-4 text-[#EDB263]" /><p className="text-[14px] text-[#F0EEE9]">{statusText}</p><p role={reason ? 'alert' : undefined} className="mt-2 text-[12px] leading-relaxed text-[#929CA5]">{reason || '通过平台登录会话和项目授权检查后载入原生界面。'}</p></div>}
    <footer className="shrink-0 px-5 py-2 border-t border-[#30363B] text-[10.5px] text-[#929CA5]">原生 Harness 只读诊断 · 全局管理员 · 接入前的历史任务不含原生日志。修复、确认、执行和归档仍在三维工作台完成。</footer>
  </section>;
}

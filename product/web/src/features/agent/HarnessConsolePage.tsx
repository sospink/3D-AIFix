import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { SlidingTabs } from '../../components/SlidingTabs';
import { displayName } from '../../domain/displayName';
import { apiMessage, liveApi } from '../production/api';
import type { Project, Session } from '../production/types';
import { Empty } from '../production/ui';
import { ConsoleAssetPicker } from './ConsoleAssetPicker';
import { nativeConsolePath, type ConsoleAccess, type ConsoleMode } from './consoleEntry';
import { inspectNativeBoot } from './nativeBoot';
import { usePlatformStatus } from '../platform/PlatformStatusProvider';

import './AgentTransition.css';

interface Props {
  project: Project; session: Session; onBack: () => void; backLabel: string; taskId?: string;
  mode: ConsoleMode; assetId: string; onScope: (mode: ConsoleMode, assetId?: string) => void;
}

/** The surrounding platform chooses the scope. The embedded native client owns all messages and input. */
export function HarnessConsolePage({ project, session, taskId, mode, assetId, onBack, backLabel, onScope }: Props) {
  const { preset } = usePlatformStatus();
  const [picker, setPicker] = useState(false);
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<{ key: string; identity: ConsoleAccess; path: string } | null>(null);
  const [failure, setFailure] = useState<{ key: string; reason: string } | null>(null);
  const asset = mode === 'consult' ? assetId : '';
  const key = [session.username, session.role, project.id, project.currentRole, project.status, mode, asset, taskId, revision].join('|');
  const empty = mode === 'consult' && !asset;
  const current = snapshot?.key === key ? snapshot : null;
  const error = failure?.key === key ? failure.reason : '';
  useEffect(() => {
    if (empty) return;
    const request = new AbortController();
    const refresh = async () => {
      try {
        const identity = await liveApi.agentConsoleAccess(project.id, asset || undefined, request.signal);
        if (request.signal.aborted) return;
        if (identity.username !== session.username) throw new Error('账号已切换，请重新进入运行台。');
        const path = nativeConsolePath(identity, project.id, mode, asset, taskId);
        setFailure(null); setSnapshot({ key, identity, path });
      } catch (err) {
        if (!request.signal.aborted) { setSnapshot(null); setFailure({ key, reason: apiMessage(err) }); }
      }
    };
    void refresh();
    return () => request.abort();
  }, [key, empty, project.id, asset, mode, session.username, taskId]);
  const tabs: { id: ConsoleMode; label: string }[] = [{ id: 'shared', label: '共享修复会话' }, { id: 'consult', label: '资产咨询' }];
  if (session.role === 'ADMIN') tabs.push({ id: 'admin', label: 'Agent 管理' });
  const choose = (id: string) => { setPicker(false); onScope('consult', id); };
  return <section className="app-page-background flex flex-1 min-h-0 flex-col" aria-label="项目 Agent">
    <header className="shrink-0 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[#30363b] px-4 py-2">
      <button type="button" className="live-page-back inline-back" onClick={onBack}><ArrowLeft size={15}/>{backLabel}</button>
      <h1 className="min-w-0 truncate text-sm" title={displayName(project.name)}>{displayName(project.name)} · Agent</h1>
      {preset && <span className="live-status neutral" title="本地预置回复，不调用外部大模型">预置演示</span>}
      <SlidingTabs ariaLabel="会话范围" size="sm" fullWidth={false} value={mode} items={tabs} onChange={next => {
        if (next === 'consult' && !asset) { setPicker(true); return; }
        onScope(next);
      }}/>
      {current && <span className="live-muted truncate text-xs">{mode === 'consult' ? `${displayName(current.identity.assetName || '')} · ${current.identity.assetVersionId?.slice(0,8)}` : mode === 'shared' ? (current.identity.canWrite ? '项目成员共享 · 可续写' : '项目成员共享 · 只读') : '管理员权限'}</span>}
      <div className="ml-auto flex items-center gap-2">
        {mode !== 'admin' && <button className="live-btn secondary" type="button" onClick={() => setPicker(true)}>{mode === 'consult' ? '切换咨询资产' : '选择资产提问'}</button>}
        <button type="button" className="live-icon" aria-label="重新连接 Agent" onClick={() => setRevision(n => n + 1)}><RefreshCw size={15} className={!current && !error && !empty ? 'live-spin' : ''}/></button>
      </div>
    </header>
    {empty ? <Empty title="选择一项资产开始咨询" action={<button type="button" className="live-btn" onClick={() => setPicker(true)}>选择资产</button>}>在原生会话中向 AI 询问这项资产的修复建议。</Empty> : error ? <div className="m-auto p-4" role="alert">{error}</div> : <NativeFrame key={key} path={current?.path} label={tabs.find(tab=>tab.id===mode)!.label} retry={()=>setRevision(n=>n+1)}/>}
    {picker && <ConsoleAssetPicker projectId={project.id} close={() => setPicker(false)} choose={choose}/>}
  </section>;
}

function NativeFrame({ path, label, retry }: { path?: string; label: string; retry: () => void }) {
  const [ready,setReady] = useState(false);
  const [error,setError] = useState('');
  const ref = useRef<HTMLIFrameElement>(null);
  const observer = useRef<MutationObserver | null>(null);
  useEffect(() => {
    if (ready || error) return;
    const timer = window.setTimeout(()=>setError('连接时间较长，可以重新连接。'), 30000);
    return ()=>window.clearTimeout(timer);
  },[ready,error,path]);
  useEffect(()=>()=>observer.current?.disconnect(),[]);
  const loaded = () => {
    observer.current?.disconnect();
    const doc = ref.current?.contentDocument;
    if (!doc?.documentElement) { setError('运行台页面未能载入。'); return; }
    const inspect = () => {
      const result = inspectNativeBoot(doc);
      if (result === 'loading') return;
      observer.current?.disconnect();
      setError(result === 'failed' ? '原生插件加载失败。' : '');
      setReady(result === 'ready');
    };
    observer.current = new MutationObserver(inspect);
    observer.current.observe(doc.documentElement,{childList:true,subtree:true,characterData:true});
    inspect();
  };
  return <div className="agent-surface" data-ready={ready}>
    {path && <iframe ref={ref} src={path} inert={!ready} aria-hidden={!ready} title="RE:FORM Agent 运行台" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads" referrerPolicy="same-origin" onLoad={loaded} onError={()=>setError('无法连接原生服务。')}/>}
    <div className="agent-curtain" aria-hidden={ready}><img src="/brand/reform-mark.svg" alt=""/><p role={error?'alert':'status'}>{error || '正在打开'+label}</p>{error ? <button className="live-btn secondary" onClick={retry}>重新连接</button> : <i aria-hidden="true"/>}</div>
  </div>;
}

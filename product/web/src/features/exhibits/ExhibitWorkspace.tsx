import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Box, Eye, FileText, Focus, Layers3, Pause, Play } from 'lucide-react';
import { ExhibitModelFiles } from './ExhibitModelFiles';
import { StudioAgentPanel } from '../../components/StudioAgentPanel';
import { apiMessage } from '../production/api';
import { ErrorState, Notice, Pending, useRemote } from '../production/ui';
import { ApiClientError } from '../../shared/api/client';
import { exhibitApi } from './api';
import { ExhibitViewport } from './ExhibitViewport';
import { ExhibitWorkshop } from './ExhibitWorkshop';
import type { ExhibitCamera, ExhibitCatalogue, ExhibitScene, ExhibitVersion } from './types';
import './exhibits.css';

interface Props {
  archiveId: string;
  archiveTitle: string;
  originalUrl: string | null;
  sourceVersion: string;
  editing: boolean;
  canEdit: boolean;
  admin: boolean;
  registerLeaveGuard: (fn: () => boolean) => () => void;
  onEdit: (value: boolean) => void;
  onBack: () => void;
  onDetails: () => void;
  backLabel?: string;
  original: React.ReactNode;
}

type Track = 'original' | 'draft' | 'published';

export function ExhibitWorkspace({ archiveId, archiveTitle, originalUrl, sourceVersion, editing, canEdit,
  admin, registerLeaveGuard, onEdit, onBack, onDetails, backLabel = '返回归档中心', original }: Props) {
  const remote = useRemote(archiveId, () => exhibitApi.catalogue(archiveId));
  const [selected, select] = useState<Track | null>(null);
  const [surface, setSurface] = useState<'model' | 'scene' | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [playing, setPlaying] = useState(!matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [previewPlaybackId, setPreviewPlaybackId] = useState<string | null>(null);
  const [reset, setReset] = useState(0), [ready, setReady] = useState(false);
  const [presetRotation, setPresetRotation] = useState(false);
  const [preview, setPreview] = useState<ExhibitScene | null | undefined>();
  const capture = useRef<(() => Promise<File>) | null>(null);
  const cameraFrame = useRef<(() => ExhibitCamera) | null>(null);
  const creating = useRef(false), active = useRef(true);
  const catalogue = remote.data, draft = catalogue?.draft;
  const current = catalogue?.currentVersion ?? catalogue?.versions.find(v => v.id === catalogue.currentId);
  const making = editing && canEdit && !!draft;
  const track: Track = selected === 'original' ? 'original' : selected === 'published' && current ? 'published'
    : making ? 'draft' : current ? 'published' : 'original';
  const version = track === 'original' ? null : track === 'draft' ? draft : current;
  const scene = track === 'draft' && preview !== undefined ? preview : version?.scene ?? null;
  const studio = track === 'original' || (surface ?? (making ? 'model' : 'scene')) === 'model';
  const url = version?.modelUrl ?? originalUrl;
  const motion = version?.motion ?? 'STATIC';
  const previewingStatic = !making && track === 'published' && motion === 'STATIC' && previewPlaybackId === version?.id;
  const displayMotion = previewingStatic ? (version?.animated ? 'ANIMATION' : 'TURNTABLE') : motion;
  const save = (v: ExhibitVersion) => {
    remote.setData(old => old && ({ ...old, draft: v }));
    select('draft');
  };
  const begin = async () => {
    if (creating.current || !canEdit) return;
    setPanelOpen(true);
    if (draft) { select('draft'); setSurface('model'); onEdit(true); return; }
    creating.current = true; setBusy(true); setError('');
    try {
      const v = await exhibitApi.draft(archiveId);
      if (active.current) { save(v); setSurface('model'); onEdit(true); }
    } catch (e) { if (active.current) setError(apiMessage(e)); }
    finally { creating.current = false; if (active.current) setBusy(false); }
  };
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => { setPreview(undefined); }, [draft?.id, editing]);
  useEffect(() => {
    if (editing && canEdit && catalogue && !draft && !busy && !error) void begin();
  }, [editing, canEdit, !!catalogue, !!draft]);
  const refresh = useRef(remote.reload); refresh.current = remote.reload;
  useEffect(() => {
    const check = () => { if (!document.hidden) refresh.current(); };
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, 30000);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, []);
  if (remote.error instanceof ApiClientError && remote.error.status === 404) return <>{original}</>;
  if (remote.error) return <ErrorState error={remote.error} retry={remote.reload} />;
  if (!catalogue) return <Pending label="正在读取归档模型" />;
  if (!originalUrl && !version?.modelUrl) return <>{original}</>;
  const tracks: { id: Track; label: string; sub: string }[] = [{ id: 'original', label: '修复原件', sub: sourceVersion.slice(0, 8) }];
  if (making) tracks.push({ id: 'draft', label: '创作草稿', sub: '仅自己可见' });
  if (current) tracks.push({ id: 'published', label: '展示版本', sub: '已发布' });
  const accept = (c: ExhibitCatalogue) => {
    remote.setData(c);
    setPreviewPlaybackId(null);
    setPlaying(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    setPanelOpen(true);
    select('published');
    setSurface('scene');
    onEdit(false);
  };
  const playLabel = displayMotion === 'ANIMATION' ? (presetRotation ? '展陈旋转' : '角色动作') : '转台';
  function togglePlayback() {
    if (displayMotion !== 'STATIC') { setPlaying(value => !value); return; }
    if (version) { setPreviewPlaybackId(version.id); setPlaying(true); }
  }
  return <div className="exhibit-bench app-page-background" data-surface={studio ? 'studio' : 'scene'} data-panel={making ? 'editing' : panelOpen ? 'info' : 'closed'}>
    <div className="exhibit-bench__back"><button onClick={onBack}><ArrowLeft size={15}/>{backLabel}</button></div>
    <div className="exhibit-bench__body">
      <main className="exhibit-stage" aria-label="实时模型预览">
        <ExhibitViewport url={url} cover={version?.coverUrl ?? null} studio={studio} scene={scene}
          motion={displayMotion} playing={playing} reset={reset} captureRef={capture} cameraRef={cameraFrame}
          onReady={(loaded, rotation) => { setReady(loaded); setPresetRotation(!!rotation); }}/>
        <header className="exhibit-identity"><div><h1>{archiveTitle}</h1><button onClick={onDetails} title="归档详情" aria-label="归档详情"><FileText size={15}/></button></div>
          <small>采用版本 <code>{sourceVersion.slice(0, 8)}</code></small><span>{tracks.find(t => t.id === track)?.label}</span>
        </header>
        <div className="exhibit-stage-tools floating-panel-craft" aria-label="预览工具">
          <button aria-pressed={studio} onClick={() => setSurface('model')}><Box size={15}/>模型</button>
          <button aria-pressed={!studio} disabled={!version} onClick={() => setSurface('scene')}><Layers3 size={15}/>布景</button>
          {(displayMotion !== 'STATIC' || (!making && track === 'published')) &&
            <button disabled={!ready} onClick={togglePlayback}>
              {playing && displayMotion !== 'STATIC' ? <><Pause size={15}/>暂停播放</> :
                <><Play size={15}/>{displayMotion === 'STATIC' ? (version?.animated ? '试看动作' : '试看转台') : `播放${playLabel}`}</>}
            </button>}
          <button disabled={!ready} aria-label="复位视角" onClick={() => setReset(n => n + 1)}><Focus size={15}/>复位</button>
        </div>
      </main>
      {making && draft ? <ExhibitWorkshop key={draft.id} version={draft} admin={admin} registerLeaveGuard={registerLeaveGuard}
        catalogue={catalogue} ready={ready && track === 'draft'} canCaptureReference={ready}
        capture={capture} cameraFrame={cameraFrame}
        onReload={remote.reload} onSave={save} onPublish={accept} onClose={() => onEdit(false)}
        onStepChange={step => { select('draft'); setSurface(step === 'scene' ? 'scene' : 'model'); }}
        onScenePreview={layout => { select('draft'); setPreview(layout); setSurface('scene'); }} />
      : panelOpen ? <StudioAgentPanel className="exhibit-inspector" title="归档作品" status={current ? '已发布' : '已归档'} label="作品信息" tabs={null} onClose={() => setPanelOpen(false)} closeLabel="收起作品信息">
        <div className="exhibit-inspector__body"><h3>{version?.title ?? archiveTitle}</h3><dl>
          <div><dt>展示场景</dt><dd>{track === 'original' ? '模型视图' : scene?.title ?? '日光展厅'}</dd></div>
          <div><dt>播放方式</dt><dd>{{ STATIC: '静态陈列', TURNTABLE: '转台', ANIMATION: presetRotation ? '展陈旋转 · 预置' : '模型动作' }[motion]}</dd></div>
          {previewingStatic && <div><dt>当前预览</dt><dd>{playLabel} · {playing ? '播放中' : '已暂停'}</dd></div>}
        </dl><ExhibitModelFiles archiveId={archiveId} exhibitId={version?.id} purpose="download" /><button onClick={onDetails}><FileText size={14}/>归档详情</button></div>
        {canEdit && <footer><button className="live-btn primary" disabled={busy} onClick={() => void begin()}>{busy ? '准备草稿…' : draft ? '继续创作' : '开始创作'}</button></footer>}
      </StudioAgentPanel> : <button className="exhibit-panel-open floating-panel-craft" onClick={() => setPanelOpen(true)}><Eye size={15}/>作品信息</button>}
    </div>
    {error && <Notice>{error}</Notice>}
    <footer className="exhibit-rail" aria-label="展示版本轨道"><span>版本轨道</span>{tracks.map(t => <button key={t.id} aria-pressed={track === t.id} onClick={() => select(t.id)}><Box size={16}/><span>{t.label}<small>{t.sub}</small></span></button>)}</footer>
  </div>;
}

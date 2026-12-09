import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { FileText, Plus, Ruler, ShieldCheck, Trash2, X } from 'lucide-react';
import { MagneticItem } from '../../components/MagneticItem';
import { StudioSelect } from '../../components/StudioSelect';
import type { BoundaryLoop } from '../production/types';
import type { ContextSelection, ReferenceInput, RepairContextBundle, RepairContextDraft, RepairReference, ReferenceDimension } from './contextTypes';
import { referenceContentPath, validateReference, validateSelections } from './contextValidation';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';
import { Confirm, Modal, useRemote } from '../production/ui';
import { liveApi } from '../production/api';
import type { ReferenceVisionBinding } from './referenceVisionTypes';
import { referenceVisionEnabled } from './referenceVision';

export interface RepairContextBinding {
  bundle: RepairContextBundle | null; loading: boolean; error: string; busy: boolean; readOnly: boolean;
  batchBoundaryIds?: string[];
  boundaries: BoundaryLoop[]; focused: 'REPAIR' | 'OBSERVED' | 'OPENING';
  draft: RepairContextDraft | null; onDraftChange: (draft: RepairContextDraft) => void;
  onFocus: (kind: 'REPAIR' | 'OBSERVED' | 'OPENING', boundaryId?: string) => void;
  onReload: () => void;
  onSave: (revision: number, selections: ContextSelection[], protectionNote: string) => Promise<void>;
  onAdd: (revision: number, input: ReferenceInput, file?: File) => Promise<void>;
  onEdit: (revision: number, id: string, input: ReferenceInput) => Promise<void>;
  onDelete: (revision: number, id: string) => Promise<void>;
  vision?: ReferenceVisionBinding;
}
const field = 'w-full px-sm py-2 bg-[#141617] text-[12px] leading-relaxed text-[#F0EEE9] border border-[#33393E] focus:border-[#EDB263] rounded-[6px] focus:outline-none disabled:opacity-50';
const small = 'text-[11.5px] text-[#929CA5] leading-relaxed';
const button = 'text-[11.5px] text-primary hover:underline disabled:opacity-40 disabled:no-underline';
const block = 'p-sm rounded-[8px] bg-[#171A1C] border border-[#2B3136]';
const message = (error: unknown) => error instanceof Error ? error.message : '保存失败，请检查连接后重试。';

/** Real boundary annotations and reference cards in the original Agent panel. */
export function RepairContextPanel({ binding: b }: { binding: RepairContextBinding }) {
  const downloadAccess = useDownloadAccess();
  const canReadImages = downloadAccess.allowed('REFERENCE');
  const [editingBoundary, setEditingBoundary] = useState('');
  const [error, setError] = useState(''), [saved, setSaved] = useState('');
  const [expanded, setExpanded] = useState('');
  const [hoverPreview, setHoverPreview] = useState<{ ref: RepairReference; left: number; top: number; below: boolean } | null>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const reducedMotion = useReducedMotion();
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  const showHover = (refItem: RepairReference, target: HTMLElement) => {
    window.clearTimeout(hoverTimer.current);
    if (expanded === refItem.id) { setHoverPreview(null); return; }
    const rect = target.getBoundingClientRect();
    const width = 224;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
    const below = rect.top < 170;
    const top = below ? rect.bottom + 8 : rect.top - 8;
    hoverTimer.current = window.setTimeout(() => {
      setHoverPreview({ ref: refItem, left, top, below });
    }, 120);
  };
  const hideHover = () => {
    window.clearTimeout(hoverTimer.current);
    setHoverPreview(null);
  };
  const [referenceEditor, setReferenceEditor] = useState<RepairReference | 'new' | null>(null);
  const [preview, setPreview] = useState<RepairReference | null>(null), [deleting, setDeleting] = useState<RepairReference | null>(null);
  const visionCapability = useRemote(`${b.vision?.assetId ?? ''}|${b.vision?.versionId ?? ''}`, () => b.vision ? liveApi.resources() : Promise.resolve(null));
  const canUseVision = referenceVisionEnabled(visionCapability.data?.referenceVision);
  const bundle = b.bundle;
  const selections = b.draft?.selections ?? bundle?.selectionContext.selections ?? [];
  const protection = b.draft?.protectionNote ?? bundle?.selectionContext.protectionNote ?? '';
  const setSelections = (value: ContextSelection[] | ((previous: ContextSelection[]) => ContextSelection[])) => {
    if (bundle) b.onDraftChange({ assetVersionId: bundle.assetVersionId, baseRevision: b.draft?.baseRevision ?? bundle.revision,
      selections: typeof value === 'function' ? value(selections) : value, protectionNote: protection });
  };
  const setProtection = (value: string) => {
    if (bundle) b.onDraftChange({ assetVersionId: bundle.assetVersionId, baseRevision: b.draft?.baseRevision ?? bundle.revision,
      selections, protectionNote: value });
  };
  const storedSelections = JSON.stringify(bundle?.selectionContext.selections ?? []);
  const dirty = JSON.stringify(selections) !== storedSelections || protection !== (bundle?.selectionContext.protectionNote ?? '');
  useEffect(() => {
    setEditingBoundary(''); setError(''); setSaved('');
  }, [bundle?.assetVersionId, bundle?.revision]);
  useEffect(() => {
    setEditingBoundary(selections.find(item => item.role === (b.focused === 'OPENING' ? 'OPENING' : 'REPAIR'))?.boundaryLoopId ?? '');
  }, [b.focused]);
  const disabled = b.readOnly || b.busy || b.loading || !bundle;
  const current = selections.find(item => item.boundaryLoopId === editingBoundary);
  const edit = (patch: Partial<ContextSelection>) => {
    setSaved('');
    setSelections(previous => previous.map(item => item.boundaryLoopId === editingBoundary ? { ...item, ...patch } : item));
  };
  const save = async () => {
    if (!bundle) return;
    setError(''); setSaved('');
    try { validateSelections(selections, b.boundaries.map(item => item.id)); await b.onSave(b.draft?.baseRevision ?? bundle.revision, selections, protection); setSaved('上下文已保存，旧草案需重新生成。'); }
    catch (cause) { setError(message(cause)); }
  };
  const [confirmReload, setConfirmReload] = useState(false);
  const reload = () => {
    if (dirty) setConfirmReload(true);
    else b.onReload();
  };
  const opened = bundle?.references.find(item => item.id === expanded);
  return <div className="flex flex-col gap-3">
    {confirmReload && <Confirm title="重新读取上下文？" description="尚未保存的选区和保护说明将被服务器上已保存的内容替换。"
      action="放弃编辑并重新读取" danger disabled={b.busy} onClose={() => setConfirmReload(false)} onConfirm={async () => b.onReload()} />}
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-xs"><span className="text-[12px] text-[#929CA5]">选区上下文 · {bundle?.assetVersionId.slice(0, 8) ?? '待分析'}</span>
        <div className="flex gap-1">{([{ value: 'REPAIR', label: 'R · 修复' }, { value: 'OPENING', label: 'O · 开口' }, { value: 'OBSERVED', label: 'F · 保留' }] as const).map(tab => <button type="button" key={tab.value} onClick={() => b.onFocus(tab.value, selections.find(item => item.role === (tab.value === 'OPENING' ? 'OPENING' : 'REPAIR'))?.boundaryLoopId)} aria-pressed={b.focused === tab.value} className={`px-2 py-[3px] rounded-full text-[10.5px] border transition-colors ${b.focused === tab.value ? 'bg-[#342B20] text-[#EDB263] border-[#EDB263]/40' : 'bg-[#141617] text-[#929CA5] border-[#2B3136] hover:text-[#F0EEE9]'}`}>{tab.label}</button>)}</div>
      </div>
      {b.loading && <p className={small} role="status">正在读取版本上下文与参考资料…</p>}
      {b.error && <p role="alert" className="text-[12px] text-error">{b.error} <button type="button" onClick={reload} className={button}>重试</button></p>}
      {!bundle && !b.loading && !b.error && <p className={small}>完成网格分析后，可标记真实边界和添加版本参考。</p>}
      {bundle && <>
        {b.focused === 'OBSERVED' ? <div className={`${block} flex flex-col gap-2`}><span className="text-[13px] text-[#F0EEE9] flex items-center gap-1.5"><ShieldCheck size={14} className="text-success" />全部已观测几何</span><p className={small}>保留输入顶点和已有面，执行后以独立质量报告核查。此处为全局保护规则，不是已绘制的空间保护区。</p><label className={small}>保护说明<textarea rows={2} maxLength={2000} value={protection} onChange={event => { setProtection(event.target.value); setSaved(''); }} disabled={disabled} className={`${field} mt-1 resize-y`} placeholder="例如保留已有壁厚与表面纹理；无法确认的部分由人工复核。" /></label></div> :
          <div className={`${block} flex flex-col gap-2`}><div className="flex items-center justify-between"><span className="text-[13px] text-[#F0EEE9]">{b.focused === 'REPAIR' ? '实际待修复边界' : '人工确认的功能开口'}</span><span className="text-[10px] text-[#929CA5]">版本 r{bundle.revision}</span></div>
            <p className={small}>{b.focused === 'REPAIR' ? '从实算边界选择修复区域。通常一次处理一条边界；环向内外壳方法需将一对边界均标记为待修复，并在草案中明确成对范围。' : '人工标记需要保持开放的边界；系统未自动识别开口用途。'}</p>
            <div className="flex flex-wrap gap-1">{selections.filter(item => item.role === (b.focused === 'REPAIR' ? 'REPAIR' : 'OPENING')).map(item => <button type="button" key={item.boundaryLoopId} onClick={() => { setEditingBoundary(item.boundaryLoopId); b.onFocus(b.focused, item.boundaryLoopId); }} className={`px-2 py-1 rounded-full border text-[11px] ${editingBoundary === item.boundaryLoopId ? 'border-primary/50 bg-primary/10 text-primary' : 'border-[#33393E] text-[#BBC0C5]'}`}>{item.boundaryLoopId}{item.name ? ` · ${item.name}` : ''}</button>)}</div>
            {!disabled && <div className="flex items-center gap-2"><StudioSelect aria-label="选择需要标记的真实边界" value="" placeholder="添加边界标记" options={b.boundaries.map(loop => ({ value: loop.id, label: `${loop.id} · ${loop.edgeCount} 条边`, disabled: selections.some(item => item.boundaryLoopId === loop.id) }))} onValueChange={id => {
              const role = b.focused === 'OPENING' ? 'OPENING' : 'REPAIR';
              setSelections(previous => [...previous, { boundaryLoopId: id, role, note: '' }]); setEditingBoundary(id); setSaved(''); b.onFocus(b.focused, id);
            }} className={`${field} flex-1`} disabled={!b.boundaries.length || selections.length >= 20} /></div>}
            {b.batchBoundaryIds && b.focused === 'REPAIR' && <div className="flex flex-col gap-1.5">
              <p className={small}>实算边界组：{b.batchBoundaryIds.join('、')}。将缺损标为待修复，保留的开口标为保留开口，然后保存。</p>
              {!disabled && <button type="button" className={button} disabled={b.batchBoundaryIds.every(id => selections.some(item => item.boundaryLoopId === id))} onClick={() => {
                const ids = b.batchBoundaryIds!.filter(id => !selections.some(item => item.boundaryLoopId === id));
                setSaved(''); setSelections(previous => [...previous, ...ids.filter(id => !previous.some(item => item.boundaryLoopId === id)).map(id => ({ boundaryLoopId: id, role: 'REPAIR' as const, note: '' }))]);
                setEditingBoundary(ids[0]); b.onFocus('REPAIR', ids[0]);
              }}>将未标记边界设为待修复</button>}
            </div>}
            {current && <div className="flex flex-col gap-1.5 border-t border-[#30363B] pt-2"><label className={small}>区域名称<input value={current.name ?? ''} disabled={disabled} maxLength={80} onChange={event => edit({ name: event.target.value })} className={`${field} mt-1`} placeholder="人工命名，例如侧壁缺口" /></label><label className={small}>人工说明<textarea rows={2} value={current.note} disabled={disabled} maxLength={1000} onChange={event => edit({ note: event.target.value })} className={`${field} mt-1`} placeholder="说明该区域用途、修复依据或为什么必须保持开口。" /></label>
              {!disabled && <button type="button" onClick={() => { setSelections(previous => previous.filter(item => item.boundaryLoopId !== editingBoundary)); setEditingBoundary(''); }} className="text-[11px] text-error self-start">移除此标记</button>}</div>}
            {!selections.some(item => item.role === (b.focused === 'REPAIR' ? 'REPAIR' : 'OPENING')) && <p className={small}>尚无{b.focused === 'REPAIR' ? '待修复' : '保留开口'}标记。</p>}
          </div>}
        <div className="flex justify-between items-center gap-2 text-[11px]"><span className={dirty ? 'text-warning' : 'text-[#929CA5]'}>{b.readOnly ? '此版本上下文只读' : dirty ? '有未保存的上下文，生成前请保存' : '已与服务端同步'}</span>{!b.readOnly && <button type="button" onClick={save} disabled={disabled || !dirty} className={button}>{b.busy ? '正在保存…' : '保存上下文'}</button>}</div>
        {saved && <p role="status" className="text-[11.5px] text-success">{saved}</p>}
        {dirty && !b.readOnly && <p className="text-[10.5px] text-[#929CA5]">草稿保留在当前资产工作台会话中，关闭面板或切换阶段不会丢失；离开资产前请保存。</p>}
        {!b.readOnly && <button type="button" disabled={b.busy} onClick={reload} className={`${button} self-start`}>重新读取上下文与参考资料</button>}
        {error && <p role="alert" className="text-[11.5px] text-error leading-relaxed">{error} <button type="button" onClick={reload} className={button}>重新读取服务端版本</button><span className="block text-[#929CA5]">重新读取会丢弃当前未保存编辑；可先复制说明再重载。</span></p>}
      </>}
    </section>
    <section className="flex flex-col gap-1.5 relative"><div className="flex flex-wrap gap-2 items-center justify-between"><span className="text-[12px] text-[#929CA5]">参考资料（{bundle?.references.length ?? 0}）</span><div className="inline-flex gap-3">{b.vision && <button type="button" disabled={!canReadImages} onClick={() => b.vision?.onOpen('')} className={button}>AI理解记录</button>}<button type="button" disabled={disabled || dirty || (bundle?.references.length ?? 0) >= 12} onClick={() => setReferenceEditor('new')} className={`${button} inline-flex items-center gap-1`}><Plus size={12} />添加参考</button></div></div>
      <p className="text-[10.5px] text-[#929CA5] leading-relaxed">默认规划读取人工说明与元信息；可选图像理解需单独同意，建议经人工引用后才进入规划。尺寸是人工声明，不改变扫描几何。</p>
      {!canReadImages && bundle?.references.some(reference => reference.file) && <p role="status" className={small}>{downloadAccess.reason('REFERENCE')}参考标题与人工说明仍可查看。</p>}
      {!bundle?.references.length && <p className={small}>可添加实拍图片、尺寸规格或文字依据。</p>}
      <div className="flex flex-wrap gap-xs">{bundle?.references.map(ref => <div key={ref.id} className="relative"><MagneticItem maxOffset={2}><button type="button" onMouseEnter={e => showHover(ref, e.currentTarget)} onMouseLeave={hideHover} onFocus={e => showHover(ref, e.currentTarget)} onBlur={hideHover} onClick={() => { hideHover(); setExpanded(expanded === ref.id ? '' : ref.id); }} aria-expanded={expanded === ref.id} className={`h-[36px] pl-1.5 pr-2.5 rounded-[8px] border inline-flex items-center gap-2 text-left transition-colors ${expanded === ref.id ? 'bg-[#24282B] border-[#EDB263]/55 text-[#F0EEE9]' : 'bg-[#171A1C] border-[#2E343A] text-[#BBC0C5] hover:border-[#4A535C]'}`}>
        <span className="w-6 h-6 rounded bg-[#141617] border border-[#2B3136] flex items-center justify-center overflow-hidden">{ref.file && canReadImages ? <img key={`${ref.file.id}|${downloadAccess.cacheKey}`} alt="" src={referenceContentPath(ref.file.contentUrl, window.location.origin)} className="w-full h-full object-cover" /> : ref.kind === 'DIMENSION' ? <Ruler size={13} className="text-[#8BC7E8]" /> : <FileText size={13} className="text-[#8BC7E8]" />}</span><span className="flex flex-col"><span className="text-[11.5px] max-w-[116px] truncate">{ref.title}</span><span className="text-[10px] text-[#929CA5]">{referenceKind(ref)}</span></span></button></MagneticItem>
      </div>)}</div>
      {typeof document !== 'undefined' && createPortal(<AnimatePresence>{hoverPreview && expanded !== hoverPreview.ref.id && <motion.div
        key={hoverPreview.ref.id}
        initial={reducedMotion ? false : { opacity: 0, y: hoverPreview.below ? -4 : 4, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: hoverPreview.below ? -2 : 2 }}
        transition={{ duration: reducedMotion ? 0.01 : 0.14, ease: [0.23, 1, 0.32, 1] }}
        style={{ position: 'fixed', left: hoverPreview.left, top: hoverPreview.top, transform: hoverPreview.below ? undefined : 'translateY(-100%)' }}
        className="pointer-events-none z-[1250] w-[224px] p-sm rounded-[12px] bg-[#242428]/95 backdrop-blur-md border border-[#fcfcfc]/15 shadow-2xl">
        {hoverPreview.ref.file && canReadImages && <img key={`${hoverPreview.ref.file.id}|${downloadAccess.cacheKey}`} alt={hoverPreview.ref.title} src={referenceContentPath(hoverPreview.ref.file.contentUrl, window.location.origin)} className="h-[78px] w-full object-contain rounded-[8px] bg-[#141617] mb-1.5" />}
        <p className="text-[12px] text-[#F0EEE9] font-medium truncate">{hoverPreview.ref.title}</p>
        <p className="text-[11px] text-[#929CA5] line-clamp-2 mt-0.5">{hoverPreview.ref.description || '人工参考 · 点击展开详情'}</p>
      </motion.div>}</AnimatePresence>, document.body)}
      <AnimatePresence>{opened && <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden"><div className={`${block} mt-1 flex flex-col gap-1.5`}><div className="flex items-center justify-between gap-2"><span className="text-[12px] text-[#F0EEE9]">{opened.title}</span><span className="text-[10.5px] text-[#8BC7E8]">{referenceKind(opened)}</span></div>
        {opened.file && canReadImages && <button type="button" onClick={() => setPreview(opened)} className="rounded bg-[#141617]"><img key={`${opened.file.id}|${downloadAccess.cacheKey}`} alt={opened.title} src={referenceContentPath(opened.file.contentUrl, window.location.origin)} className="w-full max-h-36 object-contain" /></button>}
        <p className="text-[12px] text-[#BBC0C5] leading-relaxed whitespace-pre-wrap break-words">{opened.description}</p>{(opened.dimensions ?? []).map((dimension, index) => <p key={index} className="text-[11.5px] text-[#BBC0C5]">{dimension.label}：{dimension.value} {dimension.unit} · 人工声明</p>)}
        <div className="flex gap-3 flex-wrap"><button type="button" onClick={() => setPreview(opened)} className={button}>查看详情</button>{opened.file && (canReadImages ? <a href={referenceContentPath(opened.file.contentUrl, window.location.origin, true)} className={button}>下载原图</a> : <span className={small}>原图访问受限</span>)}{opened.file && b.vision && canUseVision && <button type="button" disabled={!canReadImages} onClick={() => b.vision?.onOpen(opened.id)} className={button}>{b.readOnly ? '查看AI理解记录' : 'AI理解参考图'}</button>}{!b.readOnly && <><button type="button" disabled={b.busy || dirty} onClick={() => setReferenceEditor(opened)} className={button}>编辑说明</button><button type="button" disabled={b.busy || dirty} onClick={() => setDeleting(opened)} className="text-error text-[11px] inline-flex items-center gap-1 disabled:opacity-40"><Trash2 size={11} />删除</button></>}</div></div></motion.div>}</AnimatePresence>
    </section>
    {referenceEditor && bundle && <ReferenceEditor reference={referenceEditor === 'new' ? undefined : referenceEditor} busy={b.busy} readOnly={b.readOnly} onClose={() => setReferenceEditor(null)} onSave={async (input, file) => {
      if (referenceEditor === 'new') await b.onAdd(bundle.revision, input, file); else await b.onEdit(bundle.revision, referenceEditor.id, input);
      setReferenceEditor(null);
    }} />}
    {deleting && bundle && <Confirm title="删除参考资料" description={`删除“${deleting.title}”后，旧草案失效；已执行方案的快照保留。`} action="确认删除" danger disabled={b.busy || b.readOnly} onClose={() => { if (!b.busy) setDeleting(null); }} onConfirm={async () => { setError(''); await b.onDelete(bundle.revision, deleting.id); setExpanded(''); }} />}
    {preview && <Modal title={preview.title} onClose={() => setPreview(null)}>{preview.file && (canReadImages ? <img key={`${preview.file.id}|${downloadAccess.cacheKey}`} alt={preview.title} src={referenceContentPath(preview.file.contentUrl, window.location.origin)} className="w-full max-h-[55vh] object-contain rounded mb-3" /> : <p className={`${small} mb-3`}>{downloadAccess.reason('REFERENCE')}</p>)}<p className="text-[13px] text-[#BBC0C5] whitespace-pre-wrap break-words">{preview.description || '无附加说明'}</p>{(preview.dimensions ?? []).map((item, index) => <p key={index} className="text-[12px] text-[#BBC0C5] mt-2">{item.label}：{item.value} {item.unit}（人工声明）</p>)}<p className={`${small} mt-3`}>人工提供 · {preview.createdBy || '提供者未记录'}{preview.file ? ` · ${preview.file.width} × ${preview.file.height}px · ${(preview.file.byteSize / 1024).toFixed(1)}KB` : ''}</p>{preview.file && canReadImages && <a className={`${button} inline-block mt-2`} href={referenceContentPath(preview.file.contentUrl, window.location.origin, true)}>下载原图</a>}</Modal>}
  </div>;
}
function referenceKind(reference: RepairReference) { return reference.kind === 'IMAGE' ? '参考图片' : reference.kind === 'DIMENSION' ? '尺寸规格' : '文字依据'; }
function ReferenceEditor({ reference, busy, readOnly = false, onClose, onSave }: { reference?: RepairReference; busy: boolean; readOnly?: boolean; onClose: () => void; onSave: (input: ReferenceInput, file?: File) => Promise<void> }) {
  const [kind, setKind] = useState<ReferenceInput['kind']>(reference?.kind ?? 'IMAGE');
  const [title, setTitle] = useState(reference?.title ?? ''), [description, setDescription] = useState(reference?.description ?? '');
  const [dimensions, setDimensions] = useState<ReferenceDimension[]>(reference?.dimensions ?? [{ label: '', value: 0, unit: 'mm' }]);
  const [file, setFile] = useState<File>(), [error, setError] = useState('');
  const [working, setWorking] = useState(false); const locked = working || busy;
  return <Modal title={reference ? '编辑参考说明' : '添加参考资料'} onClose={() => { if (!locked) onClose(); }}><form className="flex flex-col gap-3" onSubmit={async event => {
    event.preventDefault(); if (locked || readOnly) return; setError('');
    const input = { kind, title: title.trim(), description: description.trim(), dimensions: kind === 'DIMENSION' ? dimensions : [] };
    try { validateReference(input, file, !!reference); setWorking(true); await onSave(input, file); } catch (cause) { setError(message(cause)); } finally { setWorking(false); }
  }}><label className={small}>参考类型<StudioSelect aria-label="参考类型" className={`${field} mt-1`} value={kind} onValueChange={value => setKind(value as ReferenceInput['kind'])} disabled={!!reference || locked || readOnly} options={[{ value: 'IMAGE', label: '参考图片 · PNG/JPEG' }, { value: 'DIMENSION', label: '尺寸规格 · 人工声明' }, { value: 'NOTE', label: '文字依据' }]} /></label>
    <label className={small}>参考名称<input required autoFocus value={title} maxLength={120} onChange={event => setTitle(event.target.value)} disabled={locked || readOnly} className={`${field} mt-1`} /></label>
    {kind === 'IMAGE' && !reference && <label className={small}>图片文件<input type="file" accept="image/png,image/jpeg" required disabled={locked || readOnly} onChange={event => setFile(event.target.files?.[0])} className={`${field} mt-1`} /><span className="block mt-1">≤8MB，≤2000万像素，单边≤8192px；服务端校验真实图片。上传不自动发送AI；保存后可单独授权图像理解。</span></label>}
    <label className={small}>{kind === 'IMAGE' ? '人工图片说明 / 修复依据' : '参考说明'}<textarea rows={3} required={kind === 'NOTE'} value={description} maxLength={2000} onChange={event => setDescription(event.target.value)} disabled={locked || readOnly} className={`${field} mt-1 resize-y`} /></label>
    {kind === 'DIMENSION' && <div className="flex flex-col gap-2">{dimensions.map((dimension, index) => <div key={index} className="grid grid-cols-[1fr_80px_68px_20px] items-center gap-1.5"><input aria-label={`尺寸${index + 1}名称`} required placeholder="例如目标直径" value={dimension.label} onChange={event => setDimensions(previous => previous.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} disabled={locked || readOnly} className={field} /><input aria-label={`尺寸${index + 1}数值`} type="number" min="0.000001" step="any" required value={dimension.value || ''} onChange={event => setDimensions(previous => previous.map((item, i) => i === index ? { ...item, value: Number(event.target.value) } : item))} disabled={locked || readOnly} className={field} /><StudioSelect aria-label={`尺寸${index + 1}单位`} value={dimension.unit} onValueChange={value => setDimensions(previous => previous.map((item, i) => i === index ? { ...item, unit: value as ReferenceDimension['unit'] } : item))} disabled={locked || readOnly} options={['mm', 'cm', 'm'].map(value => ({ value, label: value }))} className={field} /><button type="button" aria-label={`移除尺寸${index + 1}`} disabled={locked || readOnly || dimensions.length === 1} onClick={() => setDimensions(previous => previous.filter((_, i) => i !== index))}><X size={13} /></button></div>)}<button type="button" disabled={locked || readOnly || dimensions.length >= 12} onClick={() => setDimensions(previous => [...previous, { label: '', value: 0, unit: 'mm' }])} className={`${button} self-start`}>添加尺寸</button><p className={small}>这些数值为人工参考，不替代扫描尺寸，不会直接缩放或修改模型。</p></div>}
    {readOnly && <p className={small}>当前项目或版本只读，暂不能提交参考修改；现有输入仍保留。</p>}{error && <p role="alert" className="text-[12px] text-error">{error}</p>}<footer className="live-form-actions"><button type="button" onClick={onClose} disabled={locked} className="live-btn secondary">取消</button><button type="submit" disabled={locked || readOnly} className="live-btn">{locked ? '正在保存…' : '保存参考'}</button></footer>
  </form></Modal>;
}

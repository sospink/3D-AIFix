import { useEffect, useRef, useState } from 'react';
import { CopyIdButton } from '../../components/CopyIdButton';
import { RepairParameterEvidence } from '../studio/RepairParameterEvidence';
import { archiveParameterEvidence } from '../studio/parameterEvidence';
import { ArrowDown, ArrowLeft, ArrowUpRight, Download, Maximize, Pause, Play, RotateCcw } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { archivedAppearanceLabel, archivedExhibitName } from '../../domain/archiveShowcase';
import type { ArchiveRecord, ModelFile } from '../production/types';
import type { ExhibitFinish } from '../../three/archiveExhibitScene';
import { dateLabel } from '../production/ui';
import { ArchiveExhibitModel } from './ArchiveExhibitModel';
import { ArchiveEvidencePanel, EvidenceStatusChip } from './ArchiveEvidencePanel';
import { ArchiveExportDialog } from './ArchiveExportDialog';
import './ArchiveShowcasePage.css';

interface Props {
  archive: ArchiveRecord;
  file: ModelFile | null;
  canPreview: boolean;
  previewReason: string;
  onBack: () => void;
  backLabel?: string;
  onAsset: () => void;
  onReload: () => void;
}
const FINISHES: { id: ExhibitFinish; name: string }[] = [
  { id: 'original', name: '归档原色' }, { id: 'ice', name: '冰蓝' },
  { id: 'pearl', name: '银白' }, { id: 'violet', name: '紫晶' },
];

export function ArchiveShowcasePage({ archive, file, canPreview, previewReason, backLabel = '归档记录', onBack, onAsset, onReload }: Props) {
  const reduced = useReducedMotion();
  const [finish, setFinish] = useState<ExhibitFinish>('original');
  const [spinning, setSpinning] = useState(!reduced);
  const [reset, setReset] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [heroVisible, setHeroVisible] = useState(true);
  const heroRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = heroRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setHeroVisible(entry.isIntersecting), { threshold: 0.05 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const name = archivedExhibitName(archive);
  const version = archive.candidateVersionId || archive.versionId || '';
  return <div className="archive-exhibit">
    <section ref={heroRef} className="archive-exhibit__hero" aria-label={`${name} · 归档展厅`}>
      <header className="archive-exhibit__top">
        <button type="button" onClick={onBack}><ArrowLeft size={15} />{backLabel}</button>
        <span>RE:FORM / ARCHIVE COLLECTION</span>
        <button type="button" onClick={() => setExporting(true)}>导出资产<ArrowUpRight size={16} /></button>
      </header>
      <div className="archive-exhibit__corner archive-exhibit__corner--left">
        <h1>{name}</h1><span>已采用 · 不可变归档<br />EDITION / {version.slice(0, 8).toUpperCase() || '—'}</span>
      </div>
      <div className="archive-exhibit__corner archive-exhibit__corner--right">
        <strong>再现，成形。</strong><span>CAPTURED. REPAIRED. ARCHIVED.<br />{archive.evidenceStatus && <EvidenceStatusChip status={archive.evidenceStatus} />}</span>
      </div>
      <div className={`archive-exhibit__wordmark${heroVisible ? '' : ' is-paused'}`} aria-hidden="true"><span>RE:FORM — {name} — </span><span>RE:FORM — {name} — </span></div>
      <div className="archive-exhibit__pedestal" aria-hidden="true">
        <img src="/archive-showcase/plinth.webp" alt="" width="1920" height="1086" draggable={false} />
      </div>
      {file && canPreview ? <ArchiveExhibitModel file={file} finish={finish} spinning={spinning && !reduced} reset={reset} />
        : <div className="archive-exhibit__unavailable" role="status">{file ? previewReason : '这份归档未包含可预览的采用模型，可下载流程清单查看。'}</div>}
      <div className="archive-exhibit__controls">
        <button type="button" aria-label={spinning ? '暂停自动旋转' : '开始自动旋转'} disabled={!file || !canPreview || !!reduced} onClick={() => setSpinning(value => !value)}>{spinning && !reduced ? <Pause size={14} /> : <Play size={14} />}</button>
        <span>{reduced ? '拖动旋转 · 滚轮缩放' : '缓缓旋转 · 拖动探索'}</span>
        <button type="button" aria-label="重置展示视角" disabled={!file || !canPreview} onClick={() => setReset(value => value + 1)}><RotateCcw size={14} /></button>
      </div>
      <div className="archive-exhibit__lower">
        <a href="#archive-exhibit-record"><ArrowDown size={15} />查看归档</a>
        <fieldset disabled={!file || !canPreview} className="archive-exhibit__finishes"><legend>展示材质</legend>
          {FINISHES.map(item => <button key={item.id} type="button" className={`archive-exhibit__swatch is-${item.id}`} aria-label={item.name} title={item.name} aria-pressed={finish === item.id} onClick={() => setFinish(item.id)} />)}
        </fieldset>
      </div>
      <footer className="archive-exhibit__footer">
        <span>✳ {dateLabel(archive.createdAt)}</span><span>{finish === 'original' ? archivedAppearanceLabel(archive) : '展示材质 · 仅改变当前外观'}</span><span><Maximize size={13} />{archive.id.slice(0, 8).toUpperCase()}</span>
      </footer>
    </section>
    <section id="archive-exhibit-record" className="archive-exhibit__record" aria-labelledby="archive-record-title">
      <header><span>01 / PROVENANCE</span><h2 id="archive-record-title">形态之外，有迹可循。</h2><p>此处展示归档当时采用的模型，后续处理不会覆盖这个版本。</p></header>
      <dl>
        <div><dt>归档编号</dt><dd className="inline-flex items-center gap-1.5">{archive.id}<CopyIdButton value={archive.id} label="复制归档编号" /></dd></div>
        <div><dt>采用版本</dt><dd className="inline-flex items-center gap-1.5">{version || '未记录'}<CopyIdButton value={version} label="复制采用版本编号" /></dd></div>
        <div><dt>采用人</dt><dd>{archive.adoptedBy || archive.createdBy || '见流程清单'}</dd></div>
        <div><dt>模型文件</dt><dd>{file ? `${file.format.toUpperCase()} · ${(file.byteSize / 1024 / 1024).toFixed(2)} MB` : '未包含可预览模型'}</dd></div>
      </dl>
      <div className="archive-exhibit__record-actions">
        <button type="button" onClick={() => setExporting(true)}><Download size={15} />下载完整归档包</button>
        <a href={`/api/v1/archives/${encodeURIComponent(archive.id)}/manifest`} download>流程清单<ArrowUpRight size={14} /></a>
        <button type="button" onClick={onAsset}>模型与文件<ArrowUpRight size={14} /></button>
      </div>
      <ArchiveEvidencePanel archiveId={archive.id} onChanged={onReload} />
      <RepairParameterEvidence approved {...archiveParameterEvidence(archive.manifest)} />
      <details><summary>查看归档流程快照</summary><pre>{JSON.stringify(archive.manifest, null, 2)}</pre></details>
    </section>
    {exporting && <ArchiveExportDialog archiveId={archive.id} onClose={() => setExporting(false)} />}
  </div>;
}

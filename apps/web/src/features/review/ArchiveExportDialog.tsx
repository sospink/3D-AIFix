import { useEffect, useRef, useState } from 'react';
import { Download, LoaderCircle } from 'lucide-react';
import { apiMessage, liveApi } from '../production/api';
import type { ArchiveExportInfo } from '../production/types';
import { bytesLabel, ErrorState, Modal, Notice, Pending } from '../production/ui';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';
import { ExhibitModelFiles } from '../exhibits/ExhibitModelFiles';

export function ArchiveExportDialog({ archiveId, onClose }: { archiveId: string; onClose: () => void }) {
  const access = useDownloadAccess();
  const canReadArchive = access.allowed('ARCHIVE');
  const [info, setInfo] = useState<ArchiveExportInfo | null>(null);
  const [infoError, setInfoError] = useState<unknown>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [downloaded, setDownloaded] = useState(false);
  const downloadAbort = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const mounted = useRef(true);
  const objectUrl = useRef<string | null>(null);
  const releaseTimer = useRef<number | undefined>(undefined);
  const release = () => {
    if (releaseTimer.current !== undefined) window.clearTimeout(releaseTimer.current);
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = null; releaseTimer.current = undefined;
  };
  useEffect(() => {
    const controller = new AbortController(); setInfo(null); setInfoError(null);
    downloadAbort.current?.abort(); release(); setDownloaded(false);
    if (!canReadArchive) return () => controller.abort();
    void liveApi.archiveExportInfo(archiveId, controller.signal).then(value => {
      if (!controller.signal.aborted) setInfo(value);
    }).catch(cause => { if (!controller.signal.aborted) setInfoError(cause); });
    return () => controller.abort();
  }, [archiveId, revision, canReadArchive, access.cacheKey]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; downloadAbort.current?.abort(); release(); };
  }, []);
  const download = async () => {
    if (locked.current || !info || !canReadArchive || info.requiredCategories?.some(category => !access.allowed(category))) return;
    locked.current = true; setBusy(true); setError(''); setDownloaded(false); release();
    const controller = new AbortController(); downloadAbort.current = controller;
    try {
      const blob = await liveApi.archiveExport(archiveId, controller.signal);
      if (controller.signal.aborted || !mounted.current) return;
      const url = URL.createObjectURL(blob); objectUrl.current = url;
      const link = document.createElement('a'); link.href = url; link.download = `reform-archive-${archiveId}.zip`;
      document.body.appendChild(link); link.click(); link.remove();
      setDownloaded(true); releaseTimer.current = window.setTimeout(release, 10000);
    } catch (cause) {
      if (mounted.current) setError(controller.signal.aborted ? '生成请求已取消。再次下载会重新检查当前权限与归档文件。' : apiMessage(cause));
    } finally {
      locked.current = false; downloadAbort.current = null;
      if (mounted.current) setBusy(false);
    }
  };
  return <Modal title="下载完整归档包" onClose={onClose}>
    {!canReadArchive ? <Notice tone="info">{access.reason('ARCHIVE')}</Notice> : infoError ? <ErrorState error={infoError} retry={() => setRevision(value => value + 1)} /> : !info ? <Pending label="正在核对归档文件清单" /> : <div className="flex flex-col gap-md">
      <p className="text-body text-text-secondary">打包本次采用时冻结的原始模型、候选、补片、报告与流程清单。之后新增或修改的资料不会混入此包。</p>
      {access.allowed('CANDIDATE') && <ExhibitModelFiles archiveId={archiveId} purpose="export" />}
      <dl className="grid grid-cols-[100px_1fr] gap-sm text-body"><dt className="text-text-muted">文件数量</dt><dd>{info.fileCount} 个</dd>
        <dt className="text-text-muted">原文件总量</dt><dd>{bytesLabel(info.totalBytes)}</dd>
        <dt className="text-text-muted">参考图片</dt><dd>{info.includesReferenceImages ? '包含当时冻结的图片文件' : '本次快照没有图片文件'}</dd>
        <dt className="text-text-muted">归档格式</dt><dd>ZIP · 含完整性校验清单</dd></dl>
      <p className="text-caption text-text-muted">服务端会逐文件核对完整性后再返回ZIP。上限 {info.maxFiles} 个文件 / {bytesLabel(info.maxBytes)}；此操作不改变归档或模型。</p>
      {busy && <p role="status" aria-live="polite" className="text-caption text-text-secondary">正在检查文件并生成归档包，请稍候…关闭此窗口会停止本次下载请求。</p>}
      {error && <Notice>{error}</Notice>}
      {downloaded && <Notice tone="success">归档包已交给浏览器下载，请在浏览器下载列表查看。</Notice>}
      {info.requiredCategories?.some(category => !access.allowed(category)) && <Notice tone="info">当前角色无权读取归档包中的部分文件类型，因此不能导出完整归档。</Notice>}
      <footer className="flex flex-wrap justify-end gap-sm">
        <button type="button" className="live-btn secondary" onClick={onClose}>{busy ? '取消并关闭' : '关闭'}</button>
        <button type="button" className="live-btn" disabled={busy || info.requiredCategories?.some(category => !access.allowed(category))} onClick={() => void download()}>
          {busy ? <LoaderCircle size={15} className="live-spin" /> : <Download size={15} />}{busy ? '正在生成' : downloaded ? '再次下载完整归档包' : '下载完整归档包'}
        </button>
      </footer>
    </div>}
  </Modal>;
}

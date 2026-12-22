import { useEffect, useRef, useState } from 'react';
import { displayName } from '../../domain/displayName';
import { AppIcon } from '../../components/AppIcon';
import type { ModelFile, AssetRecord } from '../production/types';
import { contentUrl } from '../production/api';
import { previewFile } from './assetLineage';
import { modelDownloadCategory } from '../../domain/downloadPolicy';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';
export { previewFile, currentAnalysis } from './assetLineage';

const thumbnails = new Map<string, string>();
let renderQueue = Promise.resolve();

/** Rasterize the authorized Worker preview, using one temporary renderer at a time. */
type PreviewFile = Pick<ModelFile, 'id' | 'contentUrl'>;
async function createThumbnail(file: PreviewFile, cacheKey: string, signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('预览已取消', 'AbortError');
  if (thumbnails.has(cacheKey)) return thumbnails.get(cacheKey)!;
  const response = await fetch(contentUrl(file.contentUrl), { credentials: 'same-origin', signal });
  if (response.status === 401) window.dispatchEvent(new Event('aifix:session-expired'));
  if (!response.ok) throw new Error('预览读取失败');
  if (Number(response.headers.get('content-length') || 0) > 30 * 1024 * 1024) throw new Error('请在工作台查看此大型模型');
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 30 * 1024 * 1024) throw new Error('请在工作台查看此大型模型');
  const [THREE, { GLTFLoader }] = await Promise.all([
    import('three'), import('three/examples/jsm/loaders/GLTFLoader.js'),
  ]);
  const loaded = await new GLTFLoader().parseAsync(bytes, '');
  const scene = new THREE.Scene();
  const bounds = new THREE.Box3().setFromObject(loaded.scene);
  const center = bounds.getCenter(new THREE.Vector3());
  const radius = Math.max(bounds.getSize(new THREE.Vector3()).length() / 2, .00001);
  loaded.scene.position.sub(center);
  scene.add(loaded.scene);
  scene.add(new THREE.HemisphereLight('#ffffff', '#373d40', 2.4));
  const key = new THREE.DirectionalLight('#fff5e4', 3.4);
  key.position.set(radius * 3, radius * 4, radius * 3); scene.add(key);
  const fill = new THREE.DirectionalLight('#bed2df', 1.2);
  fill.position.set(-radius * 3, radius, -radius * 2); scene.add(fill);
  const camera = new THREE.PerspectiveCamera(35, 460 / 352, radius / 100, radius * 100);
  camera.position.set(radius * 1.9, radius * 1.35, radius * 2.5);
  camera.lookAt(0, 0, 0);
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  try {
    if (signal.aborted) throw new DOMException('预览已取消', 'AbortError');
    renderer.setSize(460, 352);
    renderer.setClearColor(0x15181a, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/png');
    thumbnails.set(cacheKey, url);
    if (thumbnails.size > 100) thumbnails.delete(thumbnails.keys().next().value!);
    return url;
  } finally {
    loaded.scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      materials.forEach(material => {
        Object.values(material).forEach(value => { if (value instanceof THREE.Texture) value.dispose(); });
        material.dispose();
      });
    });
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

export function AssetPreview({ asset, compact = false }: { asset: AssetRecord; compact?: boolean }) {
  const file = previewFile(asset);
  const access = useDownloadAccess();
  const version = file ? asset.versions?.find(item => item.files.some(record => record.id === file.id)) : undefined;
  const kind = asset.summary?.previewVersionKind ?? version?.kind;
  const category = kind && file ? modelDownloadCategory({ kind }, file) : null;
  const allowed = !!category && access.projectId === asset.projectId && access.allowed(category);
  return <ModelThumbnail file={file} name={asset.name} allowed={allowed} restriction={category && !allowed ? access.reason(category) : ''} compact={compact} />;
}
export function ModelThumbnail({file, name, allowed, restriction='', compact=true}: {file?: PreviewFile|null; name:string; allowed:boolean; restriction?:string; compact?:boolean}) {
  const root = useRef<HTMLDivElement>(null);
  const access = useDownloadAccess();
  const cacheKey = `${access.cacheKey}|${file?.id ?? ''}`;
  const [preview, setPreview] = useState({ key: cacheKey, url: '' }), [error, setError] = useState('');
  const url = allowed && preview.key === cacheKey ? preview.url : '';
  useEffect(() => {
    let cancelled = false, requested = false;
    const controller = new AbortController();
    setPreview({ key: cacheKey, url: allowed ? thumbnails.get(cacheKey) ?? '' : '' }); setError('');
    if (!file || !allowed) return;
    const render = () => {
      if (requested || cancelled) return; requested = true;
      renderQueue = renderQueue.then(async () => {
        if (cancelled) return;
        try { const next = await createThumbnail(file, cacheKey, controller.signal); if (!cancelled) setPreview({ key: cacheKey, url: next }); }
        catch (reason) { if (!cancelled) setError(reason instanceof Error ? reason.message : '预览读取失败'); }
      });
    };
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) render(); }, { rootMargin: '100px' });
    if (root.current) observer.observe(root.current);
    return () => { cancelled = true; controller.abort(); observer.disconnect(); thumbnails.delete(cacheKey); };
  }, [file?.id, allowed, cacheKey]);

  return <div ref={root} className="w-full h-full flex items-center justify-center" title={restriction || error || (file ? '实际模型预览' : '分析完成后生成真实预览')}>
    {url ? <img src={url} alt={`${displayName(name)} · 实际模型预览`} className="w-full h-full object-contain" /> :
      <div className="flex flex-col items-center justify-center gap-sm text-text-muted">
        <AppIcon name={file && allowed && !error ? 'autorenew' : 'view_in_ar'} size={compact ? 22 : 42} className={file && allowed && !error ? 'animate-pulse' : ''} />
        {!compact && <span className="font-caption text-[12px] text-center px-3">{restriction || error || (file ? '读取真实模型预览…' : '等待分析生成预览')}</span>}
      </div>}
  </div>;
}

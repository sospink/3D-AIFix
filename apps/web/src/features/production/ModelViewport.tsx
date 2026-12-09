import { useEffect, useMemo, useRef, useState } from 'react';
import { MAX_LOCAL_PREVIEW_BYTES } from '../../domain/modelInputLimits';
import { randomUuid } from '../../shared/runtime/browserCrypto';
import { SpatialViewport3D, type ProjectedAnchor, type SpatialInteractionMode } from '../../components/SpatialViewport3D';
import { bindServerModel, parseModelFile, releaseServerModel } from '../../three/localModels';
import type { CameraPose } from '../../three/viewportMath';
import type { BoundaryLoop, ModelFile } from './types';
import { apiMessage, contentUrl } from './api';
import { Notice } from './ui';
import { CanvasLoading } from '../../components/CanvasLoading';
import type { DownloadCategory } from '../../domain/downloadPolicy';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';

interface Props {
  regions?: { id: string; points: number[][]; color: string; active: boolean }[];
  onPickBoundary?: (id: string) => void;
  file: ModelFile | null; patch?: ModelFile | null; viewportId: string;
  category: DownloadCategory; patchCategory?: DownloadCategory;
  referenceBounds?: { min: number[]; max: number[] }; boundary?: BoundaryLoop | null;
  upAxis?: 'Y' | 'Z';
  coordinateScale?: number;
  wireframe?: boolean; patchOpacity?: number; patchOnly?: boolean; showPatch?: boolean;
  resetSignal?: number; camera?: CameraPose | null; cameraSource?: string;
  homeCamera?: CameraPose;
  presentation?: 'studio' | 'object';
  emptyLabel?: string;
  onCamera?: (pose: CameraPose, source: string) => void;
  interactionMode?: SpatialInteractionMode;
  measureMode?: boolean;
  onSelectRegion?: () => void;
  onPickObservedPoint?: (point: [number, number, number]) => void;
  onQuaternion?: (value: [number, number, number, number]) => void;
  onAnchorProject?: (anchor: ProjectedAnchor) => void;
  onPreviewImage?: (dataUrl: string) => void;
}
/** Reuse the existing spatial lighting/camera while binding authorized server files. */
export function ModelViewport({ file, patch, category, patchCategory, viewportId, referenceBounds, boundary, regions, onPickBoundary, upAxis = 'Y', coordinateScale = 1, wireframe = false, patchOpacity = .8, patchOnly = false, showPatch = true, resetSignal, camera, cameraSource, homeCamera, presentation, emptyLabel, onCamera, interactionMode = 'orbit', measureMode = false, onSelectRegion, onPickObservedPoint, onQuaternion, onAnchorProject, onPreviewImage }: Props) {
  const access = useDownloadAccess();
  const blockedCategory = !access.allowed(category) ? category : patch && !access.allowed(patchCategory ?? category) ? patchCategory ?? category : null;
  const allowed = access.ready && !blockedCategory;
  // A new file/viewport must never render a scene backed by the previous parsed
  // model: its effect cleanup can already have released that geometry.
  const modelScope = `${access.cacheKey}|${viewportId}|${file?.id ?? ''}|${patch?.id ?? ''}|${presentation ?? 'studio'}`;
  const [assetKey, setAssetKey] = useState(''), [error, setError] = useState(''), [retry, setRetry] = useState(0);
  const [loadedScope, setLoadedScope] = useState('');
  const parsed = useRef<{ key: string; modelIds: string[] } | null>(null);
  const [rebind, setRebind] = useState(0);
  const boundsKey = JSON.stringify(referenceBounds), boundaryKey = boundary?.id ?? '';
  const regionKey = JSON.stringify(regions?.map(({ id, color, active }) => [id, color, active]));
  const anchorPoint = useMemo<[number, number, number] | null>(() => {
    if (!boundary || !referenceBounds) return null;
    const dimensions = referenceBounds.max.map((value, index) => value - referenceBounds.min[index]);
    const scale = 4 / Math.max(...dimensions);
    const center = referenceBounds.min.map((value, index) => (value + referenceBounds.max[index]) / 2);
    return [(boundary.center[0] - center[0]) * scale,
      (boundary.center[1] - referenceBounds.min[1]) * scale + .02,
      (boundary.center[2] - center[2]) * scale];
  }, [boundsKey, boundaryKey, boundary?.center[0], boundary?.center[1], boundary?.center[2]]);
  useEffect(() => {
    if (!file || !allowed) { setAssetKey(''); setLoadedScope(''); return; }
    const abort = new AbortController();
    const key = `server-${viewportId}-${file.id}-${randomUuid()}`;
    const modelIds: string[] = [];
    let baseId = '', patchId = '';
    setError(''); setAssetKey('');
    const load = async (record: ModelFile) => {
      const response = await fetch(contentUrl(record.contentUrl), { credentials: 'same-origin', signal: abort.signal });
      if (response.status === 401) window.dispatchEvent(new Event('aifix:session-expired'));
      if (!response.ok) throw new Error(response.status === 403 || response.status === 404 ? '当前账号无法读取此模型文件。' : '模型文件读取失败，请重新加载。');
      const declared = Number(response.headers.get('content-length') || 0);
      if (declared > MAX_LOCAL_PREVIEW_BYTES) throw new Error('模型超过浏览器预览上限，文件仍可按权限下载。');
      const blob = await response.blob();
      const result = await parseModelFile(new File([blob], record.name || `model.${record.format.toLowerCase()}`));
      if (abort.signal.aborted) {
        releaseServerModel('', [result.id]);
        throw new DOMException('模型加载已取消', 'AbortError');
      }
      modelIds.push(result.id);
      return result.id;
    };
    (async () => {
      try {
        baseId = await load(file);
        if (patch) patchId = await load(patch);
        if (abort.signal.aborted) return;
        parsed.current = { key, modelIds };
        bindServerModel(key, { modelId: baseId, patchModelId: patchId || undefined });
        setAssetKey(key); setLoadedScope(modelScope); setRebind(n => n + 1);
      } catch (e) { if (!abort.signal.aborted) setError(apiMessage(e)); }
    })();
    return () => { abort.abort(); parsed.current = null; releaseServerModel(key, modelIds); };
  }, [file?.id, patch?.id, viewportId, retry, allowed, access.cacheKey, modelScope]);
  useEffect(() => {
    const current = parsed.current;
    if (!current || !assetKey || !current.modelIds.length) return;
    bindServerModel(current.key, {
      modelId: current.modelIds[0], patchModelId: current.modelIds[1],
      referenceBounds, boundaryPoints: boundary?.points,
    });
    // A model key change swaps geometry in the same Three scene and keeps the camera.
    const next = `${current.key}-${randomUuid()}`;
    bindServerModel(next, { modelId: current.modelIds[0], patchModelId: current.modelIds[1], referenceBounds, boundaryPoints: boundary?.points, regions, upAxis, coordinateScale, neutralMaterial: presentation === 'object' });
    setAssetKey(next);
  }, [boundsKey, boundaryKey, regionKey, rebind, upAxis, coordinateScale, presentation]);
  // Keep the displayed composition alive until React actually commits its replacement.
  // A focus update can change both the measured rings and camera during the same frame.
  useEffect(() => () => { if (assetKey) releaseServerModel(assetKey, []); }, [assetKey]);
  if (!file) return <div className="live-viewport"><div className="live-pending">{emptyLabel ?? '选择模型版本后在这里查看真实几何。'}</div></div>;
  if (!access.ready && !access.error) return <div className="live-viewport"><CanvasLoading label="正在准备画布" /></div>;
  if (!allowed) return <div className="live-viewport"><div className="live-error-state"><Notice tone="info">{access.reason(blockedCategory ?? category)}</Notice>{!!access.error && <button type="button" className="live-btn secondary" onClick={() => void access.reload()}>重新核对文件权限</button>}</div></div>;
  if (error) return <div className="live-viewport"><div className="live-error-state"><Notice>{error}</Notice><button className="live-btn secondary" onClick={() => setRetry(n => n + 1)}>重新加载模型</button></div></div>;
  if (!assetKey || loadedScope !== modelScope) return <div className="live-viewport"><CanvasLoading label="正在准备模型" /></div>;
  return <div className="live-viewport"><SpatialViewport3D assetId={assetKey} showPatch={showPatch} showBoundary={!!boundary || !!regions?.length} patchOpacity={patchOpacity} patchOnly={patchOnly} wireframe={wireframe} measureMode={measureMode} boundingBoxMeasurement anchorPoint={anchorPoint} selectedRegion={boundary ? 'R-01' : null} interactionMode={interactionMode} resetSignal={resetSignal} externalCameraPose={camera} homeCameraPose={homeCamera} presentation={presentation} cameraSyncSourceId={cameraSource} viewportId={viewportId} onCameraPoseChange={onCamera} onSelectRegion={onSelectRegion} onPickBoundary={onPickBoundary} onPickObservedPoint={onPickObservedPoint} onQuaternionChange={onQuaternion} onAnchorProject={onAnchorProject} onPreviewImage={onPreviewImage} /></div>;
}

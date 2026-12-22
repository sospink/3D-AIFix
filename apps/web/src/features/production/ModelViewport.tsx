import { useEffect, useMemo, useRef, useState } from 'react';
import { MAX_LOCAL_PREVIEW_BYTES } from '../../domain/modelInputLimits';
import { randomUuid } from '../../shared/runtime/browserCrypto';
import { SpatialViewport3D, type CameraSnapPreset, type ProjectedAnchor, type SpatialInteractionMode } from '../../components/SpatialViewport3D';
import { bindServerModel, parseModelFile, releaseServerModel } from '../../three/localModels';
import type { CameraPose } from '../../three/viewportMath';
import type { BoundaryLoop, ModelFile } from './types';
import { apiMessage, contentUrl } from './api';
import { Notice } from './ui';
import { CanvasLoading } from '../../components/CanvasLoading';
import type { DownloadCategory } from '../../domain/downloadPolicy';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';

interface Props {
  renderLayer?: React.ComponentProps<typeof SpatialViewport3D>['renderLayer'];
  regions?: { id: string; points: number[][]; color: string; active: boolean }[];
  onPickBoundary?: (id: string) => void;
  file: ModelFile | null; patch?: ModelFile | null; viewportId: string;
  category: DownloadCategory; patchCategory?: DownloadCategory;
  referenceBounds?: { min: number[]; max: number[] }; boundary?: BoundaryLoop | null;
  upAxis?: 'Y' | 'Z';
  coordinateScale?: number;
  wireframe?: boolean; patchOpacity?: number; patchOnly?: boolean; showPatch?: boolean;
  resetSignal?: number; cameraPreset?: { preset: CameraSnapPreset; seq: number };
  camera?: CameraPose | null; cameraSource?: string;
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
/** Reuse the existing spatial lighting/camera while binding authorized server files seamlessly across version switches. */
export function ModelViewport({ file, patch, category, patchCategory, viewportId, referenceBounds, boundary, regions, onPickBoundary, upAxis = 'Y', coordinateScale = 1, wireframe = false, patchOpacity = .8, patchOnly = false, showPatch = true, resetSignal, cameraPreset, camera, cameraSource, homeCamera, presentation, emptyLabel, onCamera, interactionMode = 'orbit', measureMode = false, onSelectRegion, onPickObservedPoint, onQuaternion, onAnchorProject, onPreviewImage, renderLayer }: Props) {
  const access = useDownloadAccess();
  const blockedCategory = !access.allowed(category) ? category : patch && !access.allowed(patchCategory ?? category) ? patchCategory ?? category : null;
  const allowed = access.ready && !blockedCategory;
  // Security & viewport scope: any change here MUST drop displayed geometry immediately.
  const securityScope = `${access.cacheKey}|${viewportId}|${presentation ?? 'studio'}`;
  const fileScope = `${file?.id ?? ''}|${patch?.id ?? ''}`;
  const [assetKey, setAssetKey] = useState(''), [error, setError] = useState(''), [retry, setRetry] = useState(0);
  const [loadedSecurityScope, setLoadedSecurityScope] = useState('');
  const [switching, setSwitching] = useState(false);
  const parsed = useRef<{ key: string; modelIds: string[]; fileScope: string } | null>(null);
  const retiredModelIds = useRef<string[]>([]);
  const [rebind, setRebind] = useState(0);
  const boundsKey = JSON.stringify(referenceBounds), boundaryKey = boundary?.id ?? '';
  const regionKey = JSON.stringify(regions?.map(({ id, color, active }) => [id, color, active]));
  const latestMeta = useRef({ referenceBounds, boundary, regions, upAxis, coordinateScale, presentation });
  latestMeta.current = { referenceBounds, boundary, regions, upAxis, coordinateScale, presentation };
  const anchorPoint = useMemo<[number, number, number] | null>(() => {
    if (!boundary || !referenceBounds) return null;
    const dimensions = referenceBounds.max.map((value, index) => value - referenceBounds.min[index]);
    const scale = 4 / Math.max(...dimensions);
    const center = referenceBounds.min.map((value, index) => (value + referenceBounds.max[index]) / 2);
    return [(boundary.center[0] - center[0]) * scale,
      (boundary.center[1] - referenceBounds.min[1]) * scale + .02,
      (boundary.center[2] - center[2]) * scale];
  }, [boundsKey, boundaryKey, boundary?.center[0], boundary?.center[1], boundary?.center[2]]);

  // Immediately release geometry when authorization scope or presentation changes or component unmounts.
  useEffect(() => {
    return () => {
      if (parsed.current) {
        releaseServerModel(parsed.current.key, parsed.current.modelIds);
        parsed.current = null;
      }
      if (retiredModelIds.current.length) {
        releaseServerModel('', retiredModelIds.current);
        retiredModelIds.current = [];
      }
    };
  }, [securityScope]);

  useEffect(() => {
    if (!file || !allowed) {
      if (parsed.current) {
        releaseServerModel(parsed.current.key, parsed.current.modelIds);
        parsed.current = null;
      }
      setAssetKey(''); setLoadedSecurityScope(''); setSwitching(false);
      return;
    }
    const abort = new AbortController();
    const key = `server-${viewportId}-${file.id}-${randomUuid()}`;
    const modelIds: string[] = [];
    let committed = false;
    setError('');
    // Keep previous geometry visible while loading ONLY within the same authorized viewport scope.
    const canKeepPrevious = !!parsed.current && loadedSecurityScope === securityScope;
    if (canKeepPrevious) {
      setSwitching(true);
    } else {
      setAssetKey('');
      setSwitching(false);
    }
    const load = async (record: ModelFile) => {
      const response = await fetch(contentUrl(record.contentUrl), { credentials: 'same-origin', signal: abort.signal });
      if (response.status === 401) window.dispatchEvent(new Event('aifix:session-expired'));
      if (!response.ok) throw new Error(response.status === 403 || response.status === 404 ? '当前账号无法读取此模型文件。' : '模型文件读取失败，请重新加载。');
      const declared = Number(response.headers.get('content-length') || 0);
      if (declared > MAX_LOCAL_PREVIEW_BYTES) throw new Error('模型超过浏览器预览上限，文件仍可按权限下载。');
      const blob = await response.blob();
      const result = await parseModelFile(new File([blob], record.name || `model.${record.format.toLowerCase()}`), 'authorized');
      if (abort.signal.aborted) {
        releaseServerModel('', [result.id]);
        throw new DOMException('模型加载已取消', 'AbortError');
      }
      modelIds.push(result.id);
      return result.id;
    };
    (async () => {
      try {
        const baseId = await load(file);
        const patchId = patch ? await load(patch) : '';
        if (abort.signal.aborted) return;
        const previous = parsed.current;
        const meta = latestMeta.current;
        const nextKey = `${key}-${randomUuid()}`;
        bindServerModel(nextKey, {
          modelId: baseId, patchModelId: patchId || undefined,
          referenceBounds: meta.referenceBounds, boundaryPoints: meta.boundary?.points,
          regions: meta.regions, upAxis: meta.upAxis, coordinateScale: meta.coordinateScale,
          neutralMaterial: meta.presentation === 'object',
        });
        parsed.current = { key: nextKey, modelIds, fileScope };
        committed = true;
        if (previous) {
          retiredModelIds.current.push(...previous.modelIds);
        }
        setAssetKey(nextKey);
        setLoadedSecurityScope(securityScope);
        setSwitching(false);
        setRebind(n => n + 1);
      } catch (e) {
        if (!abort.signal.aborted) {
          setSwitching(false);
          setError(apiMessage(e));
        }
      }
    })();
    return () => {
      abort.abort();
      if (!committed && modelIds.length) {
        releaseServerModel(key, modelIds);
      }
    };
  }, [file?.id, patch?.id, viewportId, retry, allowed, securityScope, fileScope]);

  // Flush retired model buffers only after React commits the replacement assetKey.
  useEffect(() => {
    if (!retiredModelIds.current.length) return;
    const toRelease = retiredModelIds.current;
    retiredModelIds.current = [];
    releaseServerModel('', toRelease);
  }, [assetKey]);

  useEffect(() => {
    const current = parsed.current;
    if (!current || !assetKey || !current.modelIds.length || current.fileScope !== fileScope) return;
    // A model key change swaps geometry in the same Three scene and keeps the camera.
    const next = `${current.key.split('-').slice(0, 4).join('-')}-${randomUuid()}`;
    bindServerModel(next, { modelId: current.modelIds[0], patchModelId: current.modelIds[1], referenceBounds, boundaryPoints: boundary?.points, regions, upAxis, coordinateScale, neutralMaterial: presentation === 'object' });
    current.key = next;
    setAssetKey(next);
  }, [boundsKey, boundaryKey, regionKey, rebind, upAxis, coordinateScale, presentation]);

  // Release temporary binding alias keys after replacement commits.
  useEffect(() => () => { if (assetKey) releaseServerModel(assetKey, []); }, [assetKey]);

  if (!file) return <div className="live-viewport"><div className="live-pending">{emptyLabel ?? '选择模型版本后在这里查看真实几何。'}</div></div>;
  if (!access.ready && !access.error) return <div className="live-viewport"><CanvasLoading label="正在准备画布" /></div>;
  if (!allowed) return <div className="live-viewport"><div className="live-error-state"><Notice tone="info">{access.reason(blockedCategory ?? category)}</Notice>{!!access.error && <button type="button" className="live-btn secondary" onClick={() => void access.reload()}>重新核对文件权限</button>}</div></div>;
  if (error) return <div className="live-viewport"><div className="live-error-state"><Notice>{error}</Notice><button type="button" className="live-btn secondary" onClick={() => setRetry(n => n + 1)}>重新加载模型</button></div></div>;
  if (!assetKey || loadedSecurityScope !== securityScope) return <div className="live-viewport"><CanvasLoading label="正在准备模型" /></div>;
  return <div className="live-viewport">
    <SpatialViewport3D assetId={assetKey} showPatch={showPatch} showBoundary={!!boundary || !!regions?.length} patchOpacity={patchOpacity} patchOnly={patchOnly} wireframe={wireframe} measureMode={measureMode} boundingBoxMeasurement anchorPoint={anchorPoint} selectedRegion={boundary ? 'R-01' : null} interactionMode={interactionMode} resetSignal={resetSignal} cameraPreset={cameraPreset} externalCameraPose={camera} homeCameraPose={homeCamera} presentation={presentation} cameraSyncSourceId={cameraSource} viewportId={viewportId} onCameraPoseChange={onCamera} onSelectRegion={onSelectRegion} onPickBoundary={onPickBoundary} onPickObservedPoint={onPickObservedPoint} onQuaternionChange={onQuaternion} onAnchorProject={onAnchorProject} onPreviewImage={onPreviewImage} renderLayer={renderLayer} />
    {switching && <CanvasLoading label="正在切换版本" />}
  </div>;
}

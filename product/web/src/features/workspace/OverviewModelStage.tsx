import { useId, useMemo, useState, type CSSProperties, type PointerEvent, type KeyboardEvent } from 'react';
import { ArrowRight, Box, CircleCheck, Columns2, Focus, Hand, MousePointer2, RotateCcw, ScanLine } from 'lucide-react';
import { overviewGeometry, overviewModelCoordinates } from '../../domain/overviewGeometry';
import { modelDownloadCategory } from '../../domain/downloadPolicy';
import { SlidingTabs } from '../../components/SlidingTabs';
import type { CameraPose } from '../../three/viewportMath';
import { ModelViewport } from '../production/ModelViewport';
import type { AssetRecord, AssetVersion, ModelFile } from '../production/types';
import { useDownloadAccess } from '../projects/DownloadPolicyProvider';
import './OverviewModelStage.css';

export interface OverviewModelStageProps {
  asset: AssetRecord | null;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  onOpen: () => void;
  compact?: boolean;
}

type View = 'input' | 'candidate' | 'compare';

/** Actual, scoped model media shared by the review overview and operations inspector. */
export function OverviewModelStage(props: OverviewModelStageProps) {
  const access = useDownloadAccess();
  const { asset, loading, error, onRetry, compact = false } = props;
  if (loading || error || !asset || !access.ready || access.projectId !== asset.projectId) {
    const message = loading ? '正在读取模型版本…' : error || (!asset ? '选择一项资产，查看真实模型' : '正在核对当前项目文件权限…');
    return <section className={`ov-model-stage${compact ? ' is-compact' : ''}`} aria-label="当前模型预览">
      <div className="ov-model-stage__empty" role={error ? 'alert' : 'status'}>
        <Box size={compact ? 28 : 36} strokeWidth={1.2} />
        <span>{message}</span>
        {error && onRetry && <button type="button" className="ov-model-stage__text-action" onClick={onRetry}>重新读取</button>}
      </div>
    </section>;
  }
  return <OverviewModelContent key={`${asset.id}|${access.cacheKey}`} {...props} asset={asset} />;
}

function OverviewModelContent({ asset, onOpen, compact = false }: OverviewModelStageProps & { asset: AssetRecord }) {
  const access = useDownloadAccess();
  const scope = useId().replaceAll(':', '');
  const geometry = useMemo(() => overviewGeometry(asset), [asset]);
  const inputAllowed = !!geometry.inputFile && !!geometry.input && access.allowed(modelDownloadCategory(geometry.input, geometry.inputFile));
  const candidateAllowed = !!geometry.candidateFile && !!geometry.candidate && access.allowed(modelDownloadCategory(geometry.candidate, geometry.candidateFile));
  const patchAllowed = !!geometry.patchFile && !!geometry.candidate && access.allowed(modelDownloadCategory(geometry.candidate, geometry.patchFile));
  const compareAllowed = inputAllowed && candidateAllowed;
  const [view, setView] = useState<View>(!compact && compareAllowed ? 'compare' : candidateAllowed ? 'candidate' : 'input');
  const [divider, setDivider] = useState(50);
  const [draggingDivider, setDraggingDivider] = useState(false);
  const [interaction, setInteraction] = useState<'orbit' | 'pan'>('orbit');
  const [reset, setReset] = useState(0);
  const [camera, setCamera] = useState<CameraPose | null>(null);
  const [cameraSource, setCameraSource] = useState('');
  const [showBoundary, setShowBoundary] = useState(false);
  const actualView: View = view === 'compare' && compareAllowed ? 'compare'
    : view === 'candidate' && candidateAllowed ? 'candidate' : inputAllowed ? 'input' : candidateAllowed ? 'candidate' : 'input';
  const inputLabel = geometry.input?.kind === 'SOURCE' ? '原始' : '输入';
  const boundary = showBoundary ? geometry.analysis?.boundaryLoops[0] ?? null : null;
  const bounds = geometry.analysis?.bounds;
  const homeCamera = useMemo<CameraPose>(() => {
    const dimensions = bounds?.max.map((value, index) => value - bounds.min[index]);
    const height = dimensions ? dimensions[1] * 4 / Math.max(...dimensions, .001) : 3;
    const center = height / 2 + .02;
    const focus = geometry.analysis?.boundaryLoops[0]?.center;
    const dx = focus && bounds ? focus[0] - (bounds.min[0] + bounds.max[0]) / 2 : 0;
    const dz = focus && bounds ? focus[2] - (bounds.min[2] + bounds.max[2]) / 2 : 0;
    const length = Math.hypot(dx, dz);
    const direction = length > .001 ? [dx / length, dz / length] : [.55, .84];
    const compactFit = Math.max(1, height / 2.8);
    return compact
      ? { position: [3.7 * compactFit, center + 3.1 * compactFit, 5.2 * compactFit], target: [0, center, 0] }
      : { position: [direction[0] * 10, center + 3.4, direction[1] * 10], target: [0, center - .3, 0] };
  }, [bounds, compact, geometry.analysis]);
  const selectedVersion = actualView === 'input' ? geometry.input : geometry.candidate ?? geometry.input;
  const quality = geometry.candidate?.quality;
  const hasGeometry = inputAllowed || candidateAllowed;
  const onCamera = (next: CameraPose, source: string) => { setCamera(next); setCameraSource(source); };
  const resetView = () => { setCamera(null); setCameraSource(''); setReset(value => value + 1); };
  const moveDivider = (event: PointerEvent<HTMLSpanElement>) => {
    const scene = event.currentTarget.closest('.ov-model-stage__scene');
    if (!scene) return;
    const bounds = scene.getBoundingClientRect();
    if (bounds.width) setDivider(Math.max(4, Math.min(96, Math.round((event.clientX - bounds.left) / bounds.width * 100))));
  };
  const dividerKey = (event: KeyboardEvent<HTMLSpanElement>) => {
    const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!direction && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault(); event.stopPropagation();
    setDivider(value => event.key === 'Home' ? 4 : event.key === 'End' ? 96 : Math.max(4, Math.min(96, value + direction * (event.shiftKey ? 5 : 1))));
  };
  const render = (version: AssetVersion | null, file: ModelFile | null, candidate: boolean) => {
    if (!version || !file) return null;
    const coordinates = overviewModelCoordinates(version, file, asset);
    return <ModelViewport file={file} patch={candidate && patchAllowed ? geometry.patchFile : null}
      category={modelDownloadCategory(version, file)} patchCategory="CANDIDATE"
      viewportId={`overview-${scope}-${candidate ? 'candidate' : 'input'}`}
      referenceBounds={version.kind === 'SOURCE' ? undefined : bounds}
      boundary={version.kind === 'SOURCE' ? null : boundary}
      upAxis={coordinates.upAxis} coordinateScale={coordinates.coordinateScale}
      camera={camera} cameraSource={cameraSource} onCamera={onCamera}
      homeCamera={homeCamera}
      presentation="object"
      interactionMode={interaction} resetSignal={reset} showPatch={candidate && patchAllowed} patchOpacity={.94} />;
  };
  return <section className={`ov-model-stage${compact ? ' is-compact' : ''}`} aria-label={`${asset.name} · 三维预览`}>
    <header className="ov-model-stage__header">
      <div className="ov-model-stage__identity"><strong title={asset.name}>{asset.name}</strong><span>{selectedVersion?.id.slice(0, 8) ?? '待分析'} · {actualView === 'compare' ? '输入 / 候选' : actualView === 'candidate' ? '候选' : inputLabel}</span></div>
      {!compact && <div className="ov-model-stage__switch"><SlidingTabs ariaLabel="概览模型显示方式" size="sm" showAmberDot={false} fullWidth={false}
        value={actualView} onChange={setView} items={[
          { id: 'input', label: inputLabel, disabled: !inputAllowed },
          { id: 'candidate', label: '候选', disabled: !candidateAllowed },
          ...(compareAllowed ? [{ id: 'compare' as const, label: '对比' }] : []),
        ]} /></div>}
    </header>
    <div className="ov-model-stage__scene">
      {hasGeometry ? <>
        {actualView === 'compare' ? <>
          <div className="ov-model-stage__layer">{render(geometry.input, geometry.inputFile, false)}</div>
          <div className="ov-model-stage__layer ov-model-stage__layer--candidate" style={{ clipPath: `inset(0 0 0 ${divider}%)` }}>
            {render(geometry.candidate, geometry.candidateFile, true)}
          </div>
          <div className={`ov-model-stage__divider${draggingDivider ? ' is-dragging' : ''}`} style={{ left: `${divider}%` }}>
            <i className="ov-model-stage__split-tag is-left" aria-hidden="true">{inputLabel}</i>
            <i className="ov-model-stage__split-tag is-right" aria-hidden="true">候选</i>
            <span role="slider" tabIndex={0} aria-label="拖动输入与候选分界线" aria-valuemin={4} aria-valuemax={96} aria-valuenow={divider}
              aria-valuetext={`输入占 ${divider}%，候选占 ${100 - divider}%`}
              onPointerDown={event => { event.preventDefault(); event.stopPropagation(); setDraggingDivider(true); event.currentTarget.setPointerCapture(event.pointerId); moveDivider(event); }}
              onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) moveDivider(event); }}
              onPointerUp={event => { setDraggingDivider(false); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
              onPointerCancel={() => setDraggingDivider(false)}
              onKeyDown={dividerKey}><Columns2 size={15} aria-hidden="true" /></span>
          </div>
        </> : <div className="ov-model-stage__layer">
          {actualView === 'candidate' ? render(geometry.candidate, geometry.candidateFile, true) : render(geometry.input, geometry.inputFile, false)}
        </div>}
        {!compact && <div className="ov-model-stage__legend" aria-label="模型图例"><span><i className="ov-model-stage__swatch" />已观测几何</span>
          {actualView !== 'input' && patchAllowed && <span><i className="ov-model-stage__swatch is-patch" />新增补片</span>}
          {boundary && <span className="ov-model-stage__boundary">边界 {boundary.id} · {boundary.edgeCount} 条边</span>}
        </div>}
        <div className="ov-model-stage__tools" aria-label="三维视图工具">
          <button type="button" aria-label="旋转模型" aria-pressed={interaction === 'orbit'} title="拖动旋转模型" onClick={() => setInteraction('orbit')}><MousePointer2 size={15} /></button>
          <button type="button" aria-label="平移模型" aria-pressed={interaction === 'pan'} title="拖动平移模型" onClick={() => setInteraction('pan')}><Hand size={15} /></button>
          {!compact && compareAllowed && <button type="button" aria-label="对比输入与候选" aria-pressed={actualView === 'compare'} title="对比输入与候选" onClick={() => setView(value => value === 'compare' ? 'candidate' : 'compare')}><Columns2 size={15} /></button>}
          {!compact && !!geometry.analysis?.boundaryLoops.length && <button type="button" aria-label="显示输入边界" aria-pressed={showBoundary} title={`显示输入边界 ${geometry.analysis.boundaryLoops[0].id}`} onClick={() => setShowBoundary(value => !value)}><ScanLine size={15} /></button>}
          <button type="button" aria-label="重置模型视角" title="重置模型视角" onClick={resetView}><RotateCcw size={15} /></button>
        </div>
      </> : <div className="ov-model-stage__empty"><Box size={32} strokeWidth={1.2} /><span>{geometry.inputFile || geometry.candidateFile ? '当前文件策略不允许读取模型' : '模型分析完成后，可在这里查看真实几何'}</span></div>}
    </div>
    {compact && <dl className="ov-model-stage__quality">
      {quality ? <>
        <dt>边界状态</dt><dd>{typeof quality.after.boundaryEdgeCount === 'number' ? quality.after.boundaryEdgeCount === 0 ? <><CircleCheck size={16} />已闭合</> : `${quality.after.boundaryEdgeCount} 条边` : '未记录'}</dd>
        <dt>原始几何</dt><dd>{quality.observedFacesPreserved === true && quality.observedVerticesMaxDeltaMm === 0 ? <><CircleCheck size={16} />已保留</> : '待核对'}</dd>
      </> : <>
        <dt>输入边界</dt><dd>{geometry.analysis ? `${geometry.analysis.boundaryLoops.length} 处` : '待分析'}</dd>
        <dt>修复候选</dt><dd>{geometry.candidate ? '暂无检查报告' : '尚未生成'}</dd>
      </>}
    </dl>}
    <footer className="ov-model-stage__footer">
      {actualView === 'compare' && compareAllowed && !compact ? <label className="ov-model-stage__range">
        <span>{inputLabel}</span><input type="range" className="kin-range" min="4" max="96" value={divider}
          style={{ '--range-pct': `${((divider - 4) / 92 * 100).toFixed(1)}%` } as CSSProperties}
          onChange={event => setDivider(Number(event.target.value))}
          aria-label="输入与候选对比位置" aria-valuetext={`输入占 ${divider}%，候选占 ${100 - divider}%`} /><span>候选</span>
      </label> : <span className="ov-model-stage__hint">{hasGeometry ? '拖动旋转 · 滚轮缩放' : '文件读取受当前项目权限控制'}</span>}
      <button type="button" className="ov-model-stage__open" onClick={onOpen}>{geometry.candidate ? '查看对比' : '进入工作台'}<ArrowRight size={14} /></button>
    </footer>
    {!compact && !geometry.candidate && <p className="ov-model-stage__notice"><Focus size={13} />当前输入尚无可比较的修复候选，方案和结果仍需人工确认。</p>}
  </section>;
}

import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Check } from 'lucide-react';
import { randomUuid } from '../../shared/runtime/browserCrypto';
import { AppIcon } from '../../components/AppIcon';
import { StudioSelect } from '../../components/StudioSelect';
import { SlidingTabs } from '../../components/SlidingTabs';
import { SpatialViewport3D } from '../../components/SpatialViewport3D';
import { canCreateAsset, normalizedBounds } from '../../domain/workflow';
import { bindLocalModel, parseModelFile, parseUploadPreview, releaseServerModel } from '../../three/localModels';
import type { ImportFileItem, ImportWizardState, ScreenId, SourceType } from '../../types';
import type { UploadDraft, UploadProgress } from './uploadSession';
import { EAGER_IMPORT_BYTES, validateMeshUpload } from '../../domain/modelInputLimits';
import { hasImportInput, inspectPackageInput, PACKAGE_INPUT_GUIDANCE } from './packageInput';

interface Props {
  step: 's05-1' | 's05-2' | 's05-3' | 's05-4';
  wizard: ImportWizardState;
  onUpdateWizard: (patch: Partial<ImportWizardState>) => void;
  onNavigate: (screen: ScreenId) => void;
  onCreateAsset: (goToAnalysis: boolean) => void;
  production?: {
    busy: boolean;
    error?: string;
    canUpload: boolean;
    onCancel: () => void;
    progress?: UploadProgress | null;
    paused?: boolean;
    storageNotice?: string;
    selectedUpload?: UploadDraft | null;
    onCancelSession?: () => void;
    resumable?: {
      items: { draft: UploadDraft; uploadedBytes?: number; expiresAt?: string }[];
      loading: boolean; error?: string; page: number; pageCount: number;
      showLocalDrafts: boolean; onChooseLocal: (local: boolean) => void;
      onPage: (page: number) => void; onReload: () => void;
      onSelect: (draft: UploadDraft) => void; onCancel: (draft: UploadDraft) => void;
    };
  };
}
const steps = ['选择来源', '文件与资源', '单位与方向', '核对并创建'];
const fieldClass = 'w-full h-10 px-sm rounded-sm border border-border-control bg-background text-body text-text-primary';
const panelClass = 'p-lg rounded-md bg-surface border border-border-subtle flex flex-col gap-md';

export function ImportWizardPage({ step, wizard, onUpdateWizard, onNavigate, onCreateAsset, production }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const parseGeneration = useRef(0);
  useEffect(() => () => { parseGeneration.current += 1; }, []);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState('');
  const reducedMotion = useReducedMotion();
  const index = Number(step.slice(-1)) - 1;
  const model = wizard.parsedModel;
  const packaged = wizard.packageInput;
  const deferred = wizard.deferredModel;
  const serverInput = packaged ?? deferred;
  const inputReady = hasImportInput(wizard);
  const locked = !!production?.busy || production?.canUpload === false;
  const glbConvention = !!production && (model?.format === 'glb' || /\.glb$/i.test(deferred?.fileName ?? ''));
  const resumeSettings = !!production?.selectedUpload;
  const bounds = normalizedBounds(model?.bounds ?? { x: 0, y: 0, z: 0 }, wizard.unit, wizard.upAxis);
  const dimensions = serverInput ? '尺寸待服务端分析' : `${bounds.x.toFixed(3)} × ${bounds.y.toFixed(3)} × ${bounds.z.toFixed(3)} mm`;
  const navigateStep = (next: number) => {
    if (locked) return;
    if (next >= 2 && (!inputReady || parsing)) return setError('请先选择有效主模型或ZIP资源包。');
    if (next === 3 && !wizard.unitConfirmed) return setError('请核对尺寸，并确认模型单位与上方向。');
    setError(''); onNavigate(`s05-${next + 1}` as Props['step']);
  };
  async function selectFiles(files: FileList | null) {
    if (!files?.length || locked) return;
    const batch = Array.from(files);
    if (production && batch.length !== 1) return setError('每次上传一个主模型或ZIP资源包；OBJ、MTL与贴图请先打包为一个ZIP。');
    const primary = batch.filter((file) => /\.(glb|obj|stl|ply|zip)$/i.test(file.name));
    if (primary.length !== 1) return setError('每次请选择一个 GLB / OBJ / STL / PLY 主模型或OBJ资源ZIP。');
    if (batch.some((file) => !/\.(glb|obj|stl|ply|zip|mtl|png|jpe?g)$/i.test(file.name))) return setError('文件组合包含不支持的格式。');
    const resume = production?.selectedUpload;
    if (resume && (primary[0].name !== resume.filename || primary[0].size !== resume.sizeBytes)) {
      return setError(`恢复“${resume.name}”需要原文件 ${resume.filename}（${(resume.sizeBytes / 1024 / 1024).toFixed(2)} MiB）。请选择该文件，或先取消原会话。`);
    }
    const generation = ++parseGeneration.current;
    setParsing(true); setError('');
    onUpdateWizard({ parsedModel: undefined, packageInput: undefined, deferredModel: undefined, unitConfirmed: false, files: [] });
    try {
      if (/\.zip$/i.test(primary[0].name)) {
        if (!production) throw new Error('ZIP需由正式服务解包分析，不能在本地预览中伪造解析结果。');
        const packageInput = await inspectPackageInput(primary[0]);
        if (generation !== parseGeneration.current) return;
        onUpdateWizard({ packageInput, parsedModel: undefined, unitConfirmed: false,
          files: [{ id: randomUuid(), file: primary[0], fileName: primary[0].name,
            role: '主模型', status: 'ready', meta: `${(primary[0].size / 1024 / 1024).toFixed(2)} MiB · 资源包待服务端规范化` }],
          unit: 'mm', upAxis: 'Y-Up', assetName: primary[0].name.replace(/\.[^.]+$/, '') });
        return;
      }
      const file = primary[0];
      const deferPreview = () => onUpdateWizard({ deferredModel: { fileName: file.name, sizeBytes: file.size },
        files: [{ id: randomUuid(), file, fileName: file.name, role: '主模型', status: 'ready', meta: '服务端分析' }],
        unit: /\.glb$/i.test(file.name) ? 'm' : 'mm', upAxis: 'Y-Up', assetName: file.name.replace(/\.[^.]+$/, '') });
      if (production) {
        validateMeshUpload(file);
        // Binary STL stores three independent coordinates per face. Let the worker
        // count unique positions before enforcing its vertex budget.
        const deferStl = /\.stl$/i.test(file.name) && file.size > 84 + 50 * Math.floor(1_000_000 / 3);
        if (file.size > EAGER_IMPORT_BYTES || deferStl) return deferPreview();
      }
      const parsed = await (production ? parseUploadPreview(file) : parseModelFile(file));
      if (generation !== parseGeneration.current) { if (production && parsed) releaseServerModel('', [parsed.id]); return; }
      if (!parsed) return deferPreview();
      const faceLimit = parsed.format === 'glb' ? 1_000_000 : 500_000;
      if (production && (parsed.faceCount > faceLimit || parsed.vertexCount > 1_000_000)) {
        releaseServerModel('', [parsed.id]);
        throw new Error(`此格式最多支持 ${faceLimit.toLocaleString()} 个三角面和 100 万个顶点。`);
      }
      bindLocalModel(parsed.id, parsed.id, 'Y-Up');
      const items: ImportFileItem[] = batch.map((file) => ({
        id: randomUuid(), file, fileName: file.name,
        role: file === primary[0] ? '主模型' : /\.mtl$/i.test(file.name) ? '材质库' : '贴图',
        status: 'ready', meta: `${(file.size / 1024 / 1024).toFixed(2)} MB · ${file === primary[0] ? '网格解析完成' : '附件已选择（未载入材质）'}`,
      }));
      onUpdateWizard({ parsedModel: parsed, files: items, unitConfirmed: false,
        unit: parsed.format === 'glb' ? 'm' : 'mm', upAxis: 'Y-Up', assetName: primary[0].name.replace(/\.[^.]+$/, '') });
    } catch (cause) {
      if (generation === parseGeneration.current) setError(cause instanceof Error ? cause.message : '文件解析失败。');
    } finally {
      if (generation === parseGeneration.current) setParsing(false);
      if (input.current) input.current.value = '';
    }
  }
  const preview = model ? <div className="relative bg-canvas rounded-md border border-border-subtle min-h-[240px] h-full overflow-hidden">
    <SpatialViewport3D assetId={model.id} showPatch={false} showBoundary={false} patchOpacity={0}
      patchOnly={false} wireframe={false} measureMode={false} selectedRegion={null}
      interactionMode="orbit" viewportId={`import-${model.id}-${wizard.upAxis}`} />
  </div> : <div className="min-h-[200px] grid place-items-center text-text-muted p-lg text-center"><div>{packaged ? <><AppIcon name="inventory_2" size={30} className="mx-auto mb-md" /><p>资源包等待服务端规范化</p><p className="text-caption mt-sm">上传后核验OBJ、材质引用与贴图，再生成实际模型预览。当前未计算尺寸或缺损。</p></> : deferred ? <p>大模型将分块上传，提交后由服务端生成分析报告和预览。</p> : '尚未选择模型'}</div></div>;
  return <div className="flex-1 min-h-0 flex flex-col overflow-y-auto bg-background">
    <header className="shrink-0 p-md md:px-xl border-b border-border-subtle bg-surface flex flex-wrap items-center gap-md">
      <button disabled={locked} className="text-label text-text-secondary disabled:opacity-40" onClick={() => index ? navigateStep(index - 1) : onNavigate('s04')}>← {index ? '上一步' : '返回资产库'}</button>
      <h1 className="text-workspace-title">导入模型 · 步骤 {index + 1} / 4 {steps[index]}</h1>
      <nav className="ml-auto flex items-center gap-1.5 flex-wrap" aria-label="导入步骤">
        {steps.map((title, i) => {
          const done = i < index;
          const active = i === index;
          return <React.Fragment key={title}>
            {i > 0 && <span aria-hidden="true" className={`hidden sm:inline-block w-4 h-[1px] transition-colors duration-200 ${done ? 'bg-success/60' : 'bg-border-subtle'}`} />}
            <button onClick={() => navigateStep(i)}
              disabled={locked || parsing || (i >= 2 && !inputReady) || (i === 3 && !wizard.unitConfirmed)} aria-current={active ? 'step' : undefined}
              className={`px-2.5 py-1 rounded-[8px] text-caption inline-flex items-center gap-1.5 transition-[background-color,color,transform] duration-150 active:not-disabled:scale-[0.97] disabled:opacity-40 ${active ? 'bg-primary-container text-primary font-medium' : done ? 'text-success hover:bg-surface-hover' : 'text-text-muted hover:text-text-secondary'}`}>
              <span className={`w-[16px] h-[16px] rounded-full inline-flex items-center justify-center text-[10px] font-technical ${done ? 'bg-success/20 text-success' : active ? 'bg-primary text-on-primary' : 'border border-border-control'}`}>{done ? <Check size={10} strokeWidth={2.5} aria-hidden="true" /> : i + 1}</span>
              <span>{title}</span>
            </button>
          </React.Fragment>;
        })}
      </nav>
    </header>
    {(error || production?.error || production?.canUpload === false) && <div role="alert" className="mx-lg mt-md p-md rounded-sm border border-error text-error text-body">{error || production?.error || '当前项目角色没有上传权限。'}</div>}
    <motion.main key={step} initial={reducedMotion ? false : { opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: reducedMotion ? 0.01 : 0.16, ease: [0.23, 1, 0.32, 1] }} className="w-full max-w-[1120px] mx-auto p-lg md:p-xxl flex-1 min-h-0 flex flex-col gap-lg">
      {index === 0 && <>
        <div className={panelClass}><h2 className="text-heading">上传模型文件</h2>
          <p className="text-body text-text-secondary">{production ? '请先在扫描软件完成采集与导出。完成四步核对后，原始文件将上传至项目存储，并排队进行实际网格分析。' : '请先在扫描软件完成采集与导出。文件仅在当前浏览器会话解析，不上传服务器；未连接扫描仪或 AI 服务。'}</p>
          <p className="text-caption text-text-muted">{production ? '静态 GLB 和二进制 STL 上限 256 MiB、500 万面；其他格式上限 200 MiB。大于32 MiB时分块上传后由服务端分析。可用修复方法随实际拓扑、规模和选区确定。GLB支持静态多网格、多材质和内嵌PNG/JPEG基础色贴图。PLY必须带面，不支持纯点云。' : '支持 GLB 内嵌资源、OBJ 几何、STL / PLY 网格；上限 100MB / 100 万三角面。'}</p>
          {production && <p className="text-caption text-text-muted">{PACKAGE_INPUT_GUIDANCE}完整限制由服务端核验，ZIP不会在浏览器中提前生成模型。</p>}
          {production && <details className="text-caption text-text-muted"><summary className="cursor-pointer">查看资源与材质限制</summary><p className="mt-sm leading-relaxed">ZIP最多256个条目，解压合计150MiB、压缩比不超过200:1。GLB最多32个材质、32张图片和256个活动网格实例；只保留不透明基础色、粗糙度与金属度。贴图限PNG/JPEG，单张8MiB/4096像素，独立图像合计32MiB。动画、骨骼、外链资源与特殊材质扩展需先在原软件转换。</p></details>}
          {production && <p className="text-caption text-text-muted">按8MiB分块上传，逐块与整文件校验。已确认分块保留24小时，暂停或刷新后重新选择原文件即可续传；可选本机目录同步工具见“采集与接入”。</p>}</div>
        <div className={`${panelClass} grid md:grid-cols-2`}>
          <label className="text-label flex flex-col gap-sm">所属项目<StudioSelect aria-label="所属项目" disabled={!!production} className={fieldClass} value={wizard.project} onValueChange={value => onUpdateWizard({ project: value })} options={(production ? [wizard.project] : ['日用品修复验证', '桌面容器结构测试']).map(value => ({ value, label: value }))} /></label>
          <label className="text-label flex flex-col gap-sm">来源登记（由用户声明）<StudioSelect aria-label="来源登记" disabled={locked || resumeSettings} className={fieldClass} value={wizard.sourceType} onValueChange={value => onUpdateWizard({ sourceType: value as SourceType })} options={(production ? ['本地导入', '真实扫描'] : ['本地导入', '真实扫描', '合成验证']).map(value => ({ value, label: value === '真实扫描' ? '原厂扫描导出（用户声明）' : value === '本地导入' ? '本地模型文件' : value }))} /></label>
          {production && <p className="text-caption text-text-muted md:col-span-2">扫描来源仅记录原厂导出文件的来源声明，不代表已连接设备SDK或验证扫描精度。设计模型与演示样件请选择本地模型文件。</p>}
          {!production && <><label className="text-label flex flex-col gap-sm">采集设备（可选）<input className={fieldClass} value={wizard.device} onChange={(e) => onUpdateWizard({ device: e.target.value })} /></label>
          <label className="text-label flex flex-col gap-sm">来源软件 / 操作员<input className={fieldClass} value={wizard.operator} onChange={(e) => onUpdateWizard({ operator: e.target.value })} /></label></>}
        </div><button disabled={locked} className="self-end px-lg h-10 rounded-sm btn-primary-craft disabled:opacity-40" onClick={() => navigateStep(1)}>下一步：选择文件与资源</button>
      </>}
      {index === 1 && <>
        <input ref={input} type="file" multiple={!production} accept={production ? '.glb,.obj,.stl,.ply,.zip' : '.glb,.obj,.stl,.ply,.mtl,.png,.jpg,.jpeg'} aria-label="选择主模型及附件" className="sr-only" disabled={locked || parsing} onChange={(e) => void selectFiles(e.target.files)} />
        <button disabled={parsing || locked} onClick={() => input.current?.click()} onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); if (!parsing && !locked) void selectFiles(e.dataTransfer.files); }}
          className="p-xxl rounded-md border border-dashed border-border-control bg-surface flex flex-col items-center gap-md">
          <AppIcon name="cloud_upload" size={28} className="text-primary" /><span>{parsing ? '正在解析模型…' : production ? '拖入或选择一个残缺模型' : '拖入或选择一个主模型及附件'}</span>
          <span className="text-caption text-text-muted">{production?.selectedUpload ? `请重新选择原文件：${production.selectedUpload.filename}，稍后将核对完整SHA-256。` : production ? '选择一个模型或资源ZIP；ZIP上传后再解包、核验并生成预览。GLB须内嵌资源。' : '重新选择会替换整个文件组；当前预览仅载入几何。'}</span>
        </button>
        {production?.resumable && <section className={panelClass} aria-label="可恢复的上传会话">
          <div className="flex flex-wrap gap-sm items-center justify-between"><h2 className="text-heading">待上传与续传</h2>
            <button type="button" disabled={locked || production.resumable.loading} className="text-caption text-primary disabled:opacity-40" onClick={production.resumable.onReload}>刷新会话</button>
          </div>
          <p className="text-caption text-text-muted">仅显示当前账号在本项目的会话。刷新后文件需重新选择；会核对原文件内容、单位、方向与资产名称，已经收到的分块不会重传。</p>
          <SlidingTabs ariaLabel="续传记录来源" value={production.resumable.showLocalDrafts ? 'local' : 'server'}
            onChange={value => production.resumable?.onChooseLocal(value === 'local')} size="sm" fullWidth={false}
            items={[{ id: 'server', label: '服务端会话' }, { id: 'local', label: '本机草稿' }]} />
          {production.resumable.error && <p role="alert" className="text-caption text-error">{production.resumable.error}</p>}
          {production.resumable.loading && <p role="status" className="text-caption text-text-muted">正在核对服务端上传会话…</p>}
          {!production.resumable.loading && !production.resumable.items.length && <p className="text-caption text-text-muted">没有待恢复的上传。</p>}
          {production.resumable.items.map(({ draft, uploadedBytes, expiresAt }) => <div key={draft.sessionId ?? draft.idempotencyKey} className="py-sm border-t border-border-subtle flex flex-wrap items-center gap-sm">
            <div className="min-w-0 flex-1 basis-[180px]"><p className="text-label break-words">{draft.name}</p><p className="text-caption text-text-muted break-words">{draft.filename} · {(draft.sizeBytes / 1024 / 1024).toFixed(2)} MiB · {draft.units} / {draft.upAxis}-Up</p>
              <p className="text-caption text-text-muted">{uploadedBytes === undefined ? '下次继续时核对服务端进度' : `已收到 ${(uploadedBytes / 1024 / 1024).toFixed(2)} MiB`}{expiresAt ? ` · 有效至 ${new Date(expiresAt).toLocaleString('zh-CN', { hour12: false })}` : ''}</p></div>
            <button type="button" disabled={locked || parsing} onClick={() => { production.resumable!.onSelect(draft); input.current?.click(); }} className="px-sm py-xs rounded-sm border border-border-control text-caption disabled:opacity-40">重新选择原文件</button>
            <button type="button" disabled={locked} onClick={() => production.resumable!.onCancel(draft)} className="px-sm py-xs text-caption text-text-muted disabled:opacity-40">取消会话</button>
          </div>)}
          {production.resumable.pageCount > 1 && <div className="flex items-center justify-end gap-md text-caption">
            <button type="button" disabled={locked || production.resumable.page <= 1} onClick={() => production.resumable!.onPage(production.resumable!.page - 1)} className="disabled:opacity-40">上一页</button>
            <span>{production.resumable.page} / {production.resumable.pageCount}</span>
            <button type="button" disabled={locked || production.resumable.page >= production.resumable.pageCount} onClick={() => production.resumable!.onPage(production.resumable!.page + 1)} className="disabled:opacity-40">下一页</button>
          </div>}
        </section>}
        {model && <div className={panelClass}><h2 className="text-heading">实际文件解析结果</h2><p className="text-body text-text-secondary">{model.faceCount.toLocaleString()} 三角面 · {model.vertexCount.toLocaleString()} 顶点 · {model.format.toUpperCase()}</p>
          {wizard.files.map((file) => <div key={file.id} className="py-sm border-t border-border-subtle flex justify-between gap-md"><span className="truncate text-label">{file.fileName}</span><span className="text-caption text-text-muted">{file.meta}</span></div>)}
        </div>}
        {deferred && <div className={panelClass}><h2 className="text-heading">服务端分析</h2><p>{deferred.fileName} · {(deferred.sizeBytes / 1024 / 1024).toFixed(1)} MiB</p><p className="text-caption text-text-muted">上传前请核对导出单位与上方向。面数、尺寸及可用修复方法在服务端分析完成后显示。</p></div>}
        {packaged && <div className={panelClass}><h2 className="text-heading">OBJ资源包</h2><p className="text-body break-words">{packaged.fileName} · {(packaged.sizeBytes / 1024 / 1024).toFixed(2)} MiB</p><p className="text-caption text-text-muted">{PACKAGE_INPUT_GUIDANCE} 尚未解包，不显示虚构面数、尺寸或预览。</p></div>}
        <button disabled={!inputReady || parsing || locked} onClick={() => navigateStep(2)} className="self-end px-lg h-10 rounded-sm btn-primary-craft disabled:opacity-40">下一步 · 单位与方向</button>
      </>}
      {index === 2 && <div className="grid md:grid-cols-[1fr_340px] gap-lg flex-1 min-h-[400px]">{preview}<section className={panelClass}>
        <h2 className="text-heading">源网格单位</h2><p className="text-caption text-text-secondary">{glbConvention ? 'GLB 按规范默认米，请核对真实尺寸。' : 'OBJ / STL / PLY 不可靠声明单位，请核对实物尺寸。'}</p>
        <StudioSelect disabled={locked || glbConvention || resumeSettings} aria-label="源网格单位" className={fieldClass} value={wizard.unit} onValueChange={value => onUpdateWizard({ unit: value as ImportWizardState['unit'], unitConfirmed: false })} options={[{ value: 'mm', label: '毫米 mm' }, { value: 'cm', label: '厘米 cm' }, { value: 'm', label: '米 m' }]} />
        <label className="text-label flex flex-col gap-sm">源网格上方向<StudioSelect aria-label="源网格上方向" disabled={locked || glbConvention || resumeSettings} className={fieldClass} value={wizard.upAxis} onValueChange={value => { if (model) bindLocalModel(model.id, model.id, value); onUpdateWizard({ upAxis: value as ImportWizardState['upAxis'], unitConfirmed: false }); }} options={['Y-Up', 'Z-Up'].map(value => ({ value, label: value }))} /></label>
        {resumeSettings && <p className="text-caption text-text-muted">续传沿用原会话的单位、方向和资产名称。若要修改，请先取消原上传会话再重新导入。</p>}
        {glbConvention && <p className="text-caption text-text-muted">GLB遵循米 / Y-Up约定；若尺寸异常，请回原厂软件修正导出设置。</p>}
        <div className="text-body text-primary break-words" data-testid="normalized-dimensions">规范化尺寸：{dimensions}</div>
        <p className="text-caption text-text-muted">{packaged ? '请按原OBJ导出设置声明单位与方向。服务端解包后才会显示实算尺寸；发现尺寸异常可上传新源版本，原始文件不被覆盖。' : '按原始坐标计算，统一存为毫米；Z-Up 转为 Y-Up。显示缩放只为适配视口，不改原始文件。'}</p>
        <label className="flex gap-sm text-label"><input disabled={locked} type="checkbox" checked={!!wizard.unitConfirmed} onChange={(e) => onUpdateWizard({ unitConfirmed: e.target.checked })} />{serverInput ? '我已根据导出设置核对单位和上方向，尺寸待服务端分析' : '我已核对单位、尺寸和上方向'}</label>
        <button disabled={!inputReady || !wizard.unitConfirmed || locked} onClick={() => navigateStep(3)} className="mt-auto h-10 rounded-sm btn-primary-craft disabled:opacity-40">确认单位并下一步</button>
      </section></div>}
      {index === 3 && <><div className="grid md:grid-cols-[1fr_1.2fr] gap-lg min-h-[300px]">{preview}<section className={panelClass}>
        <label className="text-label flex flex-col gap-sm">资产名称<input disabled={locked || resumeSettings} maxLength={120} className={fieldClass} value={wizard.assetName} onChange={(e) => onUpdateWizard({ assetName: e.target.value })} /></label>
        <p className="text-body">{wizard.project} · {wizard.sourceType}（用户登记）</p><p className="text-body" data-testid="review-dimensions">{dimensions}</p>
        <p className="text-caption text-text-secondary">{serverInput ? `${serverInput.fileName} · 面数与尺寸待服务端分析` : `${model?.fileName} · ${model?.faceCount.toLocaleString()} 三角面`}</p><p className="text-caption text-warning">{production ? '创建后保存原始字节与校验值，并分析边界、拓扑和尺寸；AI方案及实际修复需人工确认。受支持GLB/OBJ资源包保留已有贴图，补片外观由邻域推断，不代表恢复真实纹理。' : '只完成文件解析与尺寸读取。边界、壁厚、缺损识别和修复未执行；本地文件刷新后需重新导入。'}</p>
      </section></div>
      {production?.progress && <section className={panelClass} aria-label="模型上传进度" aria-busy={production.busy}>
        <div className="flex flex-wrap items-center justify-between gap-sm"><h2 className="text-heading">{({
          HASHING: '核对原文件内容', CHECKING: '读取上传会话', UPLOADING: production.paused ? '上传已暂停' : '分块上传', FINALIZING: '校验并创建资产',
        })[production.progress.stage]}</h2><span className="text-caption text-text-secondary">{(production.progress.uploadedBytes / 1024 / 1024).toFixed(2)} / {(production.progress.totalBytes / 1024 / 1024).toFixed(2)} MiB</span></div>
        <progress className="w-full h-2 accent-primary" aria-label="已由服务端确认的上传字节" max={production.progress.totalBytes} value={production.progress.uploadedBytes} />
        <p role="status" aria-live="polite" className="text-caption text-text-muted">{production.progress.stage === 'HASHING' ? '正在计算SHA-256，核对完成后才发送文件。' : production.progress.stage === 'FINALIZING' ? '服务端核对整文件并创建资产。即使响应中断，继续时也只返回同一资产。' : `服务端已确认 ${production.progress.completedChunks} / ${production.progress.chunkCount} 个分块；保留原始字节，不覆盖已存在资产。`}</p>
      </section>}
      {production?.storageNotice && <p role="status" className="text-caption text-warning">{production.storageNotice}</p>}
      <div className="flex justify-end flex-wrap gap-md">
        {!production && <button disabled={!canCreateAsset(wizard)} className="px-md h-10 rounded-sm border border-border-control disabled:opacity-40" onClick={() => onCreateAsset(false)}>仅保存资产</button>}
        {production?.busy && <button className="px-md h-10 rounded-sm border border-border-control" onClick={production.onCancel}>暂停上传</button>}
        {!production?.busy && production?.onCancelSession && <button type="button" disabled={!production.canUpload} className="px-md h-10 rounded-sm border border-border-control disabled:opacity-40" onClick={production.onCancelSession}>取消此上传会话</button>}
        <button disabled={!canCreateAsset(wizard) || locked} className="px-md h-10 rounded-sm btn-primary-craft disabled:opacity-40" onClick={() => onCreateAsset(true)}>{production?.busy ? '正在上传与创建…' : production?.selectedUpload ? '继续上传并分析' : production ? '创建资产并分析' : '创建资产并查看模型'}</button>
      </div></>}
    </motion.main>
  </div>;
}

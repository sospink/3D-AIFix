import React, { useEffect, useRef, useState } from 'react';
import { AppIcon } from '../../components/AppIcon';
import { SpatialViewport3D } from '../../components/SpatialViewport3D';
import { canCreateAsset, normalizedBounds } from '../../domain/workflow';
import { bindLocalModel, parseModelFile } from '../../three/localModels';
import type { ImportFileItem, ImportWizardState, ScreenId, SourceType } from '../../types';

interface Props {
  step: 's05-1' | 's05-2' | 's05-3' | 's05-4';
  wizard: ImportWizardState;
  onUpdateWizard: (patch: Partial<ImportWizardState>) => void;
  onNavigate: (screen: ScreenId) => void;
  onCreateAsset: (goToAnalysis: boolean) => void;
}
const steps = ['选择来源', '文件与资源', '单位与方向', '核对并创建'];
const fieldClass = 'w-full h-10 px-sm rounded-sm border border-border-control bg-background text-body text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const panelClass = 'p-lg rounded-md bg-surface border border-border-subtle flex flex-col gap-md';

export function ImportWizardPage({ step, wizard, onUpdateWizard, onNavigate, onCreateAsset }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const parseGeneration = useRef(0);
  useEffect(() => () => { parseGeneration.current += 1; }, []);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState('');
  const index = Number(step.slice(-1)) - 1;
  const model = wizard.parsedModel;
  const bounds = normalizedBounds(model?.bounds ?? { x: 0, y: 0, z: 0 }, wizard.unit, wizard.upAxis);
  const dimensions = `${bounds.x.toFixed(3)} × ${bounds.y.toFixed(3)} × ${bounds.z.toFixed(3)} mm`;
  const navigateStep = (next: number) => {
    if (next >= 2 && (!model || parsing)) return setError('请先选择并成功解析一个主模型。');
    if (next === 3 && !wizard.unitConfirmed) return setError('请核对尺寸，并确认模型单位与上方向。');
    setError(''); onNavigate(`s05-${next + 1}` as Props['step']);
  };
  async function selectFiles(files: FileList | null) {
    if (!files?.length) return;
    const batch = Array.from(files);
    const primary = batch.filter((file) => /\.(glb|obj|stl)$/i.test(file.name));
    if (primary.length !== 1) return setError('每次请选择一个 GLB / OBJ / STL 主模型，可同时附上材质资源。');
    if (batch.some((file) => !/\.(glb|obj|stl|mtl|png|jpe?g)$/i.test(file.name))) return setError('文件组合包含不支持的格式。');
    const generation = ++parseGeneration.current;
    setParsing(true); setError('');
    onUpdateWizard({ parsedModel: undefined, unitConfirmed: false, files: [] });
    try {
      const parsed = await parseModelFile(primary[0]);
      if (generation !== parseGeneration.current) return;
      const items: ImportFileItem[] = batch.map((file) => ({
        id: crypto.randomUUID(), file, fileName: file.name,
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
  </div> : <div className="min-h-[200px] grid place-items-center text-text-muted">尚未选择模型</div>;
  return <div className="flex-1 min-h-0 flex flex-col overflow-y-auto bg-background">
    <header className="shrink-0 p-md md:px-xl border-b border-border-subtle bg-surface flex flex-wrap items-center gap-md">
      <button className="text-label text-text-secondary" onClick={() => index ? navigateStep(index - 1) : onNavigate('s04')}>← {index ? '上一步' : '返回资产库'}</button>
      <h1 className="text-workspace-title">导入模型 · 步骤 {index + 1} / 4 {steps[index]}</h1>
      <nav className="ml-auto flex gap-sm flex-wrap" aria-label="导入步骤">
        {steps.map((title, i) => <button key={title} onClick={() => navigateStep(i)}
          disabled={parsing || (i >= 2 && !model) || (i === 3 && !wizard.unitConfirmed)} aria-current={i === index ? 'step' : undefined}
          className={`px-sm py-xs rounded-sm text-caption disabled:opacity-40 ${i === index ? 'bg-primary-container text-primary' : 'text-text-muted'}`}>{i + 1}. {title}</button>)}
      </nav>
    </header>
    {error && <div role="alert" className="mx-lg mt-md p-md rounded-sm border border-error text-error text-body">{error}</div>}
    <main className="w-full max-w-[1120px] mx-auto p-lg md:p-xxl flex-1 min-h-0 flex flex-col gap-lg">
      {index === 0 && <>
        <div className={panelClass}><h2 className="text-heading">上传模型文件</h2>
          <p className="text-body text-text-secondary">请先在扫描软件完成采集与导出。文件仅在当前浏览器会话解析，不上传服务器；未连接扫描仪或 AI 服务。</p>
          <p className="text-caption text-text-muted">支持 GLB 内嵌资源、OBJ 几何、STL 几何；上限 100MB / 100 万三角面。目录同步尚未接入。</p></div>
        <div className={`${panelClass} grid md:grid-cols-2`}>
          <label className="text-label flex flex-col gap-sm">所属项目<select className={fieldClass} value={wizard.project} onChange={(e) => onUpdateWizard({ project: e.target.value })}><option>日用品修复验证</option><option>桌面容器结构测试</option></select></label>
          <label className="text-label flex flex-col gap-sm">来源登记（由用户声明）<select className={fieldClass} value={wizard.sourceType} onChange={(e) => onUpdateWizard({ sourceType: e.target.value as SourceType })}><option>本地导入</option><option>真实扫描</option><option>合成验证</option></select></label>
          <label className="text-label flex flex-col gap-sm">采集设备（可选）<input className={fieldClass} value={wizard.device} onChange={(e) => onUpdateWizard({ device: e.target.value })} /></label>
          <label className="text-label flex flex-col gap-sm">来源软件 / 操作员<input className={fieldClass} value={wizard.operator} onChange={(e) => onUpdateWizard({ operator: e.target.value })} /></label>
        </div><button className="self-end px-lg h-10 rounded-sm btn-primary-craft" onClick={() => navigateStep(1)}>下一步：选择文件与资源</button>
      </>}
      {index === 1 && <>
        <input ref={input} type="file" multiple accept=".glb,.obj,.stl,.mtl,.png,.jpg,.jpeg" aria-label="选择主模型及附件" className="sr-only" onChange={(e) => void selectFiles(e.target.files)} />
        <button disabled={parsing} onClick={() => input.current?.click()} onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); if (!parsing) void selectFiles(e.dataTransfer.files); }}
          className="p-xxl rounded-md border border-dashed border-border-control bg-surface flex flex-col items-center gap-md">
          <AppIcon name="cloud_upload" size={28} className="text-primary" /><span>{parsing ? '正在解析模型…' : '拖入或选择一个主模型及附件'}</span>
          <span className="text-caption text-text-muted">重新选择会替换整个文件组；OBJ 的 MTL / 贴图作为附件保留，当前预览仅载入几何。</span>
        </button>
        {model && <div className={panelClass}><h2 className="text-heading">实际文件解析结果</h2><p className="text-body text-text-secondary">{model.faceCount.toLocaleString()} 三角面 · {model.vertexCount.toLocaleString()} 顶点 · {model.format.toUpperCase()}</p>
          {wizard.files.map((file) => <div key={file.id} className="py-sm border-t border-border-subtle flex justify-between gap-md"><span className="truncate text-label">{file.fileName}</span><span className="text-caption text-text-muted">{file.meta}</span></div>)}
        </div>}
        <button disabled={!model || parsing} onClick={() => navigateStep(2)} className="self-end px-lg h-10 rounded-sm btn-primary-craft disabled:opacity-40">下一步 · 单位与方向</button>
      </>}
      {index === 2 && <div className="grid md:grid-cols-[1fr_340px] gap-lg flex-1 min-h-[400px]">{preview}<section className={panelClass}>
        <h2 className="text-heading">源网格单位</h2><p className="text-caption text-text-secondary">{model?.format === 'glb' ? 'GLB 按规范默认米，请核对真实尺寸。' : 'OBJ / STL 不可靠声明单位，请核对实物尺寸。'}</p>
        <select aria-label="源网格单位" className={fieldClass} value={wizard.unit} onChange={(e) => onUpdateWizard({ unit: e.target.value as ImportWizardState['unit'], unitConfirmed: false })}><option value="mm">毫米 mm</option><option value="cm">厘米 cm</option><option value="m">米 m</option></select>
        <label className="text-label flex flex-col gap-sm">源网格上方向<select className={fieldClass} value={wizard.upAxis} onChange={(e) => { if (model) bindLocalModel(model.id, model.id, e.target.value); onUpdateWizard({ upAxis: e.target.value as ImportWizardState['upAxis'], unitConfirmed: false }); }}><option>Y-Up</option><option>Z-Up</option></select></label>
        <div className="text-body text-primary break-words" data-testid="normalized-dimensions">规范化尺寸：{dimensions}</div>
        <p className="text-caption text-text-muted">按原始坐标计算，统一存为毫米；Z-Up 转为 Y-Up。显示缩放只为适配视口，不改原始文件。</p>
        <label className="flex gap-sm text-label"><input type="checkbox" checked={!!wizard.unitConfirmed} onChange={(e) => onUpdateWizard({ unitConfirmed: e.target.checked })} />我已核对单位、尺寸和上方向</label>
        <button disabled={!model || !wizard.unitConfirmed} onClick={() => navigateStep(3)} className="mt-auto h-10 rounded-sm btn-primary-craft disabled:opacity-40">确认单位并下一步</button>
      </section></div>}
      {index === 3 && <><div className="grid md:grid-cols-[1fr_1.2fr] gap-lg min-h-[300px]">{preview}<section className={panelClass}>
        <label className="text-label flex flex-col gap-sm">资产名称<input className={fieldClass} value={wizard.assetName} onChange={(e) => onUpdateWizard({ assetName: e.target.value })} /></label>
        <p className="text-body">{wizard.project} · {wizard.sourceType}（用户登记）</p><p className="text-body" data-testid="review-dimensions">{dimensions}</p>
        <p className="text-caption text-text-secondary">{model?.fileName} · {model?.faceCount.toLocaleString()} 三角面</p><p className="text-caption text-warning">只完成文件解析与尺寸读取。边界、壁厚、缺损识别和修复未执行；本地文件刷新后需重新导入。</p>
      </section></div><div className="flex justify-end flex-wrap gap-md">
        <button disabled={!canCreateAsset(wizard)} className="px-md h-10 rounded-sm border border-border-control disabled:opacity-40" onClick={() => onCreateAsset(false)}>仅保存资产</button>
        <button disabled={!canCreateAsset(wizard)} className="px-md h-10 rounded-sm btn-primary-craft disabled:opacity-40" onClick={() => onCreateAsset(true)}>创建资产并查看模型</button>
      </div></>}
    </main>
  </div>;
}

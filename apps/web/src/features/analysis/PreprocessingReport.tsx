import type { MeshAnalysis } from '../production/types';
import { measuredValue } from './analysisDiagnostics';

export function PreprocessingReport({ report }: { report: NonNullable<MeshAnalysis['preprocessing']> }) {
  const simplification = report.operations.find(item => item.operation === 'SIMPLIFY_MESH');
  const denoise = report.operations.find(item => item.operation === 'FEATURE_PRESERVING_BILATERAL_FAIRING');
  const rotation = report.operations.find(item => item.operation === 'EXPLICIT_AXIS_ROTATION');
  return <section className="rounded-sm border border-border-subtle p-sm text-[12px] leading-relaxed" aria-label="工作版本预处理结果">
    <h3 className="font-medium text-text-primary">本工作版本的预处理</h3>
    <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 pt-2 text-[11.5px] text-text-secondary">
      <dt>三角面</dt><dd className="font-technical text-right">{report.before.topology.faces.toLocaleString()} → {report.after.topology.faces.toLocaleString()}</dd>
      <dt>顶点</dt><dd className="font-technical text-right">{report.before.topology.vertices.toLocaleString()} → {report.after.topology.vertices.toLocaleString()}</dd>
      <dt>{rotation ? '总变更最大位移（含旋转）' : '保留顶点最大位移'}</dt><dd className="font-technical text-right">{measuredValue(report.maxRetainedVertexDisplacementMm)} mm</dd>
      {denoise && <><dt>降噪实际最大位移 / 上限</dt><dd className="font-technical text-right">{measuredValue(denoise.actualMaxDisplacementMm ?? null)} / {measuredValue(denoise.maxDisplacementMm ?? null)} mm</dd></>}
      {rotation && <><dt>X / Y / Z 手动旋转</dt><dd className="font-technical text-right">{rotation.rotationDegrees?.join(' / ')}°</dd></>}
      <dt>实际网格变化</dt><dd className="text-right">{report.geometryChanged ? '已发生' : '未发生'}</dd>
    </dl>
    {simplification?.targetReached === false && <p role="status" className="mt-2 text-warning">简化未达到目标 {simplification.requestedTargetFaces?.toLocaleString()} 面。为保留边界、UV缝与拓扑，实际保留 {report.after.topology.faces.toLocaleString()} 面，请核对结果。</p>}
    <p className="mt-2 text-[11px] text-text-muted">以上仅描述派生网格变化。原始文件未修改，不代表噪声已去除或扫描精度提升。</p>
  </section>;
}

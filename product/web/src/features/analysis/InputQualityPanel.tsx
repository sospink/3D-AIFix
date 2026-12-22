import type { BoundaryLoop, MeshAnalysis } from '../production/types';
import { automaticRepairBlocked, measuredBatch, measuredValue, supportsTopologyCleanup } from './analysisDiagnostics';
import { PreprocessingReport } from './PreprocessingReport';

/** Measured input evidence within the existing inspector, never a scan-accuracy score. */
export function InputQualityPanel({ analysis, boundary }: { analysis: MeshAnalysis; boundary?: BoundaryLoop | null }) {
  const quality = analysis.inputQuality;
  const blocked = automaticRepairBlocked(analysis);
  if (!quality && !analysis.diagnostics?.length && !analysis.preprocessing) return <p className="text-[11.5px] leading-relaxed text-text-muted">此历史分析未记录网格采样诊断；需要时可对当前输入重新分析。</p>;
  return <section aria-label="输入网格诊断" className="flex flex-col gap-2 min-w-0">
    {analysis.preprocessing && <PreprocessingReport report={analysis.preprocessing} />}
    {blocked && <p role="alert" className="text-[12px] leading-relaxed text-error">{measuredBatch(analysis) ? '当前网格已获得成组修复预检。请核对并保存各边界用途，再制定补片和退化面清理方案。' : supportsTopologyCleanup(analysis) ? '诊断到可清理的退化面。当前仅可规划整网格拓扑清理。' : '输入存在阻止自动修复的网格结构问题。请先处理诊断项，再重新分析；不会通过补洞掩盖这些问题。'}</p>}
    {!!analysis.diagnostics?.length && <ul className="flex flex-col gap-2 text-[11.5px] leading-relaxed">
      {analysis.diagnostics.map(item => <li key={item.code} className={`rounded-sm border border-border-subtle px-sm py-2 ${item.blocksAutomaticRepair ? 'text-error' : item.severity === 'WARNING' ? 'text-warning' : 'text-text-secondary'}`}>
        <span className="font-medium">{item.blocksAutomaticRepair ? '需先处理' : item.severity === 'WARNING' ? '请核对' : '说明'} · {item.count.toLocaleString()}</span>
        <p className="mt-1">{item.message}</p>
      </li>)}
    </ul>}
    {quality && <details className="rounded-sm border border-border-subtle bg-background p-sm text-[12px]">
      <summary className="cursor-pointer text-text-secondary">网格结构与采样</summary>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 pt-3 text-[11.5px] text-text-secondary">
        <dt>已引用 / 未引用顶点</dt><dd className="text-right font-technical">{quality.referencedVertexCount.toLocaleString()} / {quality.unusedVertexCount.toLocaleString()}</dd>
        <dt>重复三角面</dt><dd className="text-right font-technical">{quality.duplicateFaceCount.toLocaleString()}</dd>
        <dt>同向重复 / 双向面组</dt><dd className="text-right font-technical">{quality.sameWindingDuplicateFaceCount.toLocaleString()} / {quality.opposedWindingDuplicateFaceGroupCount.toLocaleString()}</dd>
        <dt>边长中位数 / P95 · mm</dt><dd className="text-right font-technical">{measuredValue(quality.edgeLengthMm.median)} / {measuredValue(quality.edgeLengthMm.p95)}</dd>
        <dt>面面积中位数 · mm²</dt><dd className="text-right font-technical">{measuredValue(quality.triangleAreaMm2.median)}</dd>
        {boundary?.sampling && <><dt>{boundary.id} 边长范围 · mm</dt><dd className="text-right font-technical">{measuredValue(boundary.sampling.edgeLengthMm.min)}–{measuredValue(boundary.sampling.edgeLengthMm.max)}</dd></>}
      </dl>
      <p className="pt-3 text-[11px] leading-relaxed text-text-muted">以上是当前网格的结构与采样统计，不代表扫描噪声、设备精度或缺失原貌误差。未引用点仍保留，多部件不自动视为损坏。</p>
    </details>}
    {analysis.source?.format === 'ply' && <p className="text-[11px] leading-relaxed text-text-muted">PLY 仅规范化几何；颜色、原始法线和自定义属性不保留。四边面在满足条件时转为三角面，纯点云不进行曲面重建。</p>}
  </section>;
}

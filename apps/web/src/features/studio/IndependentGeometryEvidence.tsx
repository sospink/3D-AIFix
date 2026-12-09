import type { QualityReport } from '../production/types';

const mm = (value?: number | null) => typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(3)} mm` : '—';

export function IndependentGeometryEvidence({ quality }: { quality: QualityReport }) {
  const global = quality.independentGeometry?.selfIntersection;
  const thickness = quality.independentGeometry?.wallThickness;
  const accuracy = quality.independentGeometry?.shapeAccuracy;
  const local = quality.localPatchQuality?.localIntersection;
  const globalResult = global?.status === 'FAIL' ? `检出 ${global.intersectionCount ?? '—'} 对相交面`
    : global?.status === 'PASS' && global.allEligiblePairsChecked ? '检查范围内未发现相交'
    : global?.status === 'INCOMPLETE' ? '检查未覆盖全部面' : '待补全局检查';
  const thicknessResult = thickness?.status === 'EVALUATED' ? `采样最小 ${mm(thickness.distanceMm?.min)}`
    : thickness?.status === 'INCOMPLETE' ? '采样不完整' : '待补壁厚测量';
  const accuracyResult = accuracy?.status === 'EVALUATED' && typeof accuracy.worstP95Mm === 'number'
    ? `与配准参照的双向 P95 ${mm(accuracy.worstP95Mm)}`
    : '待提供同坐标系的完整参照';
  const rows = [
    { title: '缺失形状误差', result: accuracyResult, detail: accuracy?.status === 'EVALUATED' ? `每个方向采样 ${accuracy.samplesPerDirection ?? '—'} 点。` : '缺失区域的几何误差尚无实测值。' },
    { title: '全模型自交', result: globalResult, detail: global?.testedPairCount != null ? `已检测 ${global.testedPairCount.toLocaleString()} 对非相邻三角面。` : local ? `此报告另有补片局部检查，检测了 ${local.testedPairCount.toLocaleString()} 对面。` : '此报告未提供全模型自交结果。' },
    { title: '采样壁厚', result: thicknessResult, detail: thickness?.status === 'EVALUATED'
      ? `有效 ${thickness.validCount ?? '—'} / ${thickness.sampleCount ?? '—'} 个采样点。${thickness.minimumRequiredMm == null ? '最低壁厚要求待人工确认。' : `最低要求 ${mm(thickness.minimumRequiredMm)}。`}`
      : '需要在可测的封闭部位采样到对侧表面。' },
  ];
  return <>{rows.map(row => <div key={row.title} className="pt-2 border-t border-[#2B3136]">
    <div className="flex justify-between gap-sm"><span>{row.title}</span><span className="text-text-primary text-right">{row.result}</span></div>
    <p className="mt-1 text-[11.5px] text-text-muted">{row.detail}</p>
  </div>)}</>;
}

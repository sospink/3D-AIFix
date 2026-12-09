import type { QualityReport } from '../production/types';

type Measurements = NonNullable<QualityReport['independentGeometry']>;
type Finding = { result: string; detail: string; warning?: boolean };
const present = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const mm = (value: number) => `${value.toLocaleString('zh-CN', { maximumFractionDigits: 4 })} mm`;
const historical = { result: '报告未记录', detail: '如需此项证据，可对同一候选重新进行独立检查。' };
const unknown = { result: '检查结果不完整', detail: '请查看原始报告，核对本项状态和测量记录。' };

function shapeFinding(shape: Measurements['shapeAccuracy']): Finding {
  if (!shape) return historical;
  if (shape.status === 'EVALUATED') {
    if (!present(shape.worstP95Mm)) return unknown;
    return { result: `双向 P95 ${mm(shape.worstP95Mm)}`, detail: `${present(shape.samplesPerDirection) ? `每个方向采样 ${shape.samplesPerDirection.toLocaleString()} 点，` : ''}取两个方向中较大的 P95。请按项目容差复核。` };
  }
  switch (shape.reasonCode) {
    case 'NO_REGISTERED_WITHHELD_REGION': return { result: '缺少可比对的独立区域', detail: '请核对补片导出，并准备与当前输入配准的独立完整参照。' };
    case 'FACE_BUDGET': return { result: '候选面数超出检查预算', detail: '请对完整候选安排离线复测。此次未计算缺失区域误差。' };
    case 'DISTANCE_BUDGET': return { result: '补片超出距离计算预算', detail: '请为补片与独立参照安排更高预算的双向距离复测。' };
    case 'WITHHELD_DIGEST_MISMATCH': return { result: '独立参照文件校验失败', detail: '请核对参照文件版本和摘要，再重新比对。', warning: true };
    default: return unknown;
  }
}

function intersectionFinding(check: Measurements['selfIntersection'], local: QualityReport['localPatchQuality']): Finding {
  if (!check) return local?.localIntersection ? { result: '未记录全模型检查', detail: '本报告仅记录补片局部相交检查。如需全模型结论，请重新检测候选。' } : historical;
  const tested = present(check.testedPairCount) ? `已检验 ${check.testedPairCount.toLocaleString()} 对非共顶点面。` : '';
  const found = present(check.intersectionCount) && check.intersectionCount > 0;
  const budgetHint: Record<string, string> = {
    FACE_BUDGET: '候选面数超出预算，请对完整候选离线复测。',
    BROADPHASE_BUDGET: '邻近面筛选超出预算，请安排更高预算的全模型复测。',
    PAIR_BUDGET: '候选面配对检查超出预算，请继续复测剩余面。',
  };
  const limit = budgetHint[check.reasonCode ?? ''];
  if (found || check.status === 'FAIL') return { result: found ? `检出${check.allEligiblePairsChecked === true ? ' ' : '至少 '}${check.intersectionCount} 对相交面` : '已检出相交', detail: `${tested}${limit ?? '请复核相交位置并调整候选。'}`, warning: true };
  if (check.status === 'PASS' && check.allEligiblePairsChecked === true) return { result: '检查范围内未发现相交', detail: `${tested}共顶点面不在此项检查范围内。` };
  if (limit) return { result: '全模型检查未完成', detail: `${tested}${limit}` };
  if (check.reasonCode === 'SCIPY_UNAVAILABLE') return { result: '计算节点缺少检测组件', detail: '请管理员在 Worker 安装 SciPy，再次运行全模型自交检查。' };
  return unknown;
}

function wallFinding(wall: Measurements['wallThickness'], after: QualityReport['after']): Finding {
  if (!wall) return historical;
  const min = wall.distanceMm?.min;
  const count = present(wall.validCount) && present(wall.sampleCount) ? `有效采样 ${wall.validCount}/${wall.sampleCount}。` : '';
  if (present(min) && (wall.status === 'EVALUATED' || wall.status === 'INCOMPLETE')) {
    const limit = wall.minimumRequiredMm;
    const below = wall.assessment === 'SAMPLES_BELOW_THRESHOLD' || (present(limit) && min < limit);
    const assessment = present(limit) ? `最低要求 ${mm(limit)}。` : '报告未指定最低壁厚。';
    const detail = below ? '请复核薄壁位置。' : '结果仅代表采样位置。';
    const partial = wall.status === 'INCOMPLETE' ? '部分法线未命中对侧表面。' : '';
    return { result: `${below ? '低于要求 · ' : ''}采样最小 ${mm(min)}`, detail: `${count}${assessment}${partial}${detail}`, warning: below };
  }
  switch (wall.reasonCode) {
    case 'REQUIRES_CLOSED_CONSISTENT_MESH': {
      const defects = [after.watertight === false && '网格未封闭', after.consistentWinding === false && '面绕序不一致',
        present(after.nonManifoldEdgeCount) && after.nonManifoldEdgeCount > 0 && `含 ${after.nonManifoldEdgeCount} 条非流形边`,
        present(after.degenerateFaceCount) && after.degenerateFaceCount > 0 && `含 ${after.degenerateFaceCount} 个退化面`].filter(Boolean);
      return { result: '网格不满足测厚条件', detail: `${defects.length ? defects.join('、') + '。' : ''}请核对开口用途与拓扑，选用封闭、绕序一致的候选复测。` };
    }
    case 'DEGENERATE_FACE': return { result: '存在退化面', detail: '请清理零面积三角面，再重新采样壁厚。' };
    case 'FACE_BUDGET': return { result: '候选面数超出测厚预算', detail: '请安排更高预算的对壁采样。' };
    case 'FACE_BUDGET_OR_EMPTY': return present(after.faceCount) && after.faceCount < 4
      ? { result: '有效面数不足', detail: '请核对完整候选模型后重新测量。' }
      : { result: '面数不在测量范围', detail: '请核对候选面数，按模型规模安排离线测量。' };
    case 'NO_OPPOSING_EXIT_FOR_SOME_NORMALS': return { result: '未取得完整对壁样本', detail: `${count}请核对子区域的对侧表面和法向，再补测。` };
    default: return unknown;
  }
}

export function IndependentGeometryEvidence({ quality }: { quality: QualityReport }) {
  const evidence = quality.independentGeometry;
  const rows = [
    { title: '缺失形状误差', ...shapeFinding(evidence?.shapeAccuracy) },
    { title: '全模型自交', ...intersectionFinding(evidence?.selfIntersection, quality.localPatchQuality) },
    { title: '采样壁厚', ...wallFinding(evidence?.wallThickness, quality.after) },
  ];
  return <>{rows.map(row => <div key={row.title} className="pt-2 border-t border-[#2B3136]">
    <div className="flex justify-between gap-sm"><span>{row.title}</span><span className={`${row.warning ? 'text-warning' : 'text-text-primary'} text-right`}>{row.result}</span></div>
    <p className="mt-1 text-[11.5px] text-text-muted">{row.detail}</p>
  </div>)}</>;
}

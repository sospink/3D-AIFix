export interface RepairOption {
  strategy: string;
  parameters: Record<string, unknown>;
  parameterBounds?: Record<string, {min: number; max: number}>;
  reason?: string;
}
export function objectFields(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
const descriptions: Record<string, [string, string, string]> = {
  boundaryLoopId:['目标边界','编号','修补此条已识别边界。'],
  boundaryLoopIds:['目标边界组','编号','仅修补此组缺口。'],
  removeDegenerateFaces:['清理退化面','开关','移除重复索引造成的零面积面。'],
  reconstructionMode:['重建方式','枚举','研究补建需要评审新建表面的形状。'],
  'freeform.smoothing':['平滑系数','无量纲','控制拟合曲面对邻近采样点的平滑程度。'],
  'freeform.maxDeviationMm':['最大拟合偏差','mm','允许拟合曲面与验证采样点之间的偏差上限。'],
  'freeform.targetEdgeMm':['补片目标边长','mm','决定新三角面的目标尺度。'],
  'localSymmetry.seamGapMm':['接缝容差','mm','允许目标边界与参照区域间的接缝间距。'],
  'localSymmetry.transitionMm':['过渡宽度','mm','控制复制曲面与原始边缘之间的过渡范围。'],
  'localSymmetry.collarTension':['连接带张力','无量纲','控制新建连接带的张力。'],
  'symmetryPlane.normal':['对称平面法向','单位向量','以当前工作坐标系表示平面的朝向。'],
  'symmetryPlane.offsetMm':['对称平面偏移','mm','从坐标原点沿法向到平面的有符号距离。'],
  'symmetryPlane.source':['对称平面来源','枚举','记录该平面的测量或确认依据。'],
  'donorRegion.centerMm':['参照区中心','mm','扫描坐标系中用于复制表面的参照位置。'],
  'donorRegion.radiusMm':['参照区半径','mm','选取参照位置附近有效几何的半径。'],
  'donorRegion.source':['参照区来源','枚举','记录参照区域的测量或确认依据。'],
};
export function parameterRows(parameters: Record<string,unknown>, prefix = ''): {path:string; name:string; unit:string; meaning:string; value:unknown}[] {
  return Object.entries(parameters).flatMap(([key,value])=>{
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) return parameterRows(objectFields(value), path);
    const [name,unit,meaning] = descriptions[path] ?? [key, '—', '当前修复方法记录的参数。'];
    return [{ path, name, unit, meaning, value }];
  });
}
export function readPath(value:unknown, path:string):unknown {
  return path.split('.').reduce<unknown>((v,k)=>objectFields(v)[k],value);
}
export function archiveParameterEvidence(manifest?: Record<string, unknown>) {
  const plan = objectFields(manifest?.plan);
  const payload = objectFields(objectFields(manifest?.execution).payload);
  return { parameters: objectFields(payload.parameters ?? plan.approvedParameters),
    options: readPath(manifest,'planningExecution.payload.autoRecognition.options') as RepairOption[] | undefined,
    strategy: String(payload.strategy ?? readPath(plan,'draft.strategy') ?? '') };
}

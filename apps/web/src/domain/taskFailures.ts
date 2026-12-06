export interface TaskFailureDescription { title: string; advice: string; code: string; }
const codes: Record<string, [string, string]> = {
  OBJ_LINE_COMPLEXITY_LIMIT: ['OBJ 文件含过长的单行', '请在原厂软件重新导出标准 OBJ，或改用 STL / GLB / 带面的 PLY。修正后在“模型与文件”中上传新的输入版本。'],
  MODEL_COMPLEXITY_LIMIT: ['网格规模超过当前计算上限', '当前最多处理50万三角面、100万顶点。请保留原始扫描，另导出可处理的工作副本；系统不会静默降低精度。'],
  PLY_POINT_CLOUD_REQUIRES_SURFACE_RECONSTRUCTION: ['此 PLY 是点云，尚无可修复的面', '请先在原厂软件重建曲面并导出三角网格。上传点云不等于已完成曲面重建。'],
  PLY_QUAD_MUST_BE_SIMPLE_CONVEX_PLANAR: ['PLY 四边面不符合当前解析条件', '请在原厂软件将凹面、扭曲面转换为三角面，再上传新版本。'],
  PLY_FACE_POLYGON_UNSUPPORTED: ['PLY 包含不支持的多边形', '请将多边形转换为三角面后重新导出，不能用不正确的拆面代替实际网格。'],
  EXTERNAL_GLB_RESOURCE_FORBIDDEN: ['GLB 引用了外部资源', '请将资源嵌入 GLB 后再上传。平台不会读取模型指定的外部地址。'],
  EXTERNAL_OBJ_RESOURCE_FORBIDDEN: ['OBJ 包含尚未支持的外部资源', '请导出单独几何文件或使用资源内嵌的 GLB；保留原始材质和贴图备份。'],
  STATIC_GLB_ONLY: ['当前 GLB 含动画或骨骼', '请另导出静态物品网格，当前流程不处理动画或骨骼变形。'],
  STATIC_GLB_TRIANGLES_REQUIRED: ['GLB 不是受支持的静态三角网格', '请在原厂软件三角化并导出静态 GLB。'],
  COMPRESSED_OR_REQUIRED_GLB_EXTENSION_UNSUPPORTED: ['GLB 使用了暂不支持的必需扩展', '请导出不依赖压缩或特殊扩展的静态 GLB，或使用 OBJ / STL。'],
  EMPTY_MODEL: ['文件没有可处理的网格', '请确认导出的文件包含有效顶点和三角面。原始文件仍保留，不会以示例模型代替。'],
  NO_OPEN_BOUNDARY: ['当前网格没有可补的开放边界', '网格闭合不代表真实物品完整；请人工检查缺损，不要强制套用补洞方法。'],
  BOUNDARY_SELECTION_REQUIRED: ['需要明确选择待修复边界', '请回到当前输入，选择并保存真实 REPAIR 边界后重新规划。功能开口应保留。'],
  BOUNDARY_NOT_FOUND: ['方案边界不属于当前输入', '输入或边界已变化，请基于当前版本重新分析、标记和规划。'],
  TARGET_NOT_SAVED_REPAIR_BOUNDARY: ['目标尚未保存为待修复边界', '先保存当前输入的 REPAIR 标记；OPENING 功能开口不能自动补洞。'],
  REPAIR_CONTEXT_REVISION_MISMATCH: ['修复上下文版本已变化', '重新读取选区与参考资料，核对后重新生成方案，不能复用旧批准。'],
  CONFIRMED_SYMMETRY_PLANE_REQUIRED: ['缺少明确确认的对称平面', '镜像修复需要人员核对具体平面；模型建议本身不能代替确认。'],
  MIRROR_OBSERVED_GEOMETRY_ASYMMETRIC: ['已观测几何不满足镜像前提', '请核对对称假设或转人工处理，不要为获得闭合网格改动原始几何。'],
  NO_RECOVERABLE_MIRRORED_PATCH: ['无法从已观测区域构造镜像补片', '当前信息不足以支持这条镜像路线，请增加依据或转人工处理。'],
  PATCH_REFINEMENT_BUDGET_EXCEEDED: ['补片计算超过当前预算', '请检查边界尺度与采样，核对局部方法是否适用；系统未发布未经检查的候选。'],
  GEOMETRY_TIMEOUT: ['几何计算超时', '检查模型规模、输入质量与执行资源，再决定是否手动重新分析或制定新方案。'],
  HARNESS_TIMEOUT: ['方案规划超时', '查看 Agent 运行台与服务连接。确认上次调用状态后，再手动发起新规划，避免重复调用。'],
  HARNESS_CONTEXT_CONSTRAINTS_NOT_ENFORCED: ['规划结果未满足保存的上下文约束', '请核对边界与人工参考后重新规划；该结果不能直接执行。'],
};
export function describeTaskFailure(raw: string | null | undefined): TaskFailureDescription {
  const code=(raw??'').trim().slice(0,500), exact=Object.hasOwn(codes,code)?codes[code]:undefined;
  if(exact)return {code,title:exact[0],advice:exact[1]};
  if(/^PLY_.*(UNSUPPORTED|REQUIRED)|^UNSUPPORTED_PLY_/.test(code))
    return {code,title:'PLY 结构或属性暂不支持',advice:'请在原厂软件导出带三角面的标准 PLY 1.0；纯点云和复杂面不能直接进入当前修复流程。'};
  if(/^(INVALID_PLY_|PLY_NON_FINITE|PLY_INTEGER_|PLY_.*TRUNCATED|PLY_.*INDEX)/.test(code))
    return {code,title:'PLY 文件结构或坐标校验未通过',advice:'请检查文件是否完整，重新导出有效三角网格；平台不会跳过损坏内容后宣称导入成功。'};
  if(/^(INVALID_|NON_FINITE|NON_TRIANGULAR|MODEL_SCALE)/.test(code))
    return {code,title:'模型数据校验未通过',advice:'请核对文件完整性、单位、坐标与网格结构，修正后上传新的输入版本。'};
  if(/COMPLEXITY_LIMIT|TOO_LARGE/.test(code))
    return {code,title:'输入规模超过当前处理限制',advice:'请保留原始扫描，另导出符合当前限制的工作副本，避免未经说明地降低精度。'};
  if(/^HARNESS_|^AI_|^MODEL_PROVIDER_/.test(code))
    return {code,title:'方案规划未完成',advice:'查看 Agent 执行记录和模型服务状态，核对上次调用结果后再决定是否重新规划。失败不会自动批准修复。'};
  return {code,title:'本次任务未完成',advice:'请查看执行记录与输入诊断，核对原因后再手动处理。原始文件仍保留，未使用示例结果替代。'};
}

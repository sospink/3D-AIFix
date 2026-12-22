export type FailureRecovery = 'INPUT' | 'ANALYSIS' | 'PLAN' | 'WORKING_VERSION';
export interface TaskFailureDescription { title: string; advice: string; code: string; recovery: FailureRecovery; recoveryLabel: string; }
const codes: Record<string, [string, string]> = {
  DONOR_REGION_MISSES_OBSERVED_COMPONENT: ['参照区没有命中完好部件', '请转动工作模型，重新点选对侧的完好表面并核对搜索半径。'],
  DONOR_REGION_AMBIGUOUS_COMPONENTS: ['参照区命中了多个部件', '请缩小搜索半径或把参照点移到目标部件中央。'],
  DONOR_REGION_MUST_BE_ON_OBSERVED_SIDE: ['参照点位于缺损侧', '请核对平面方向，再点选缺损对侧的完好部件。'],
  OBJ_LINE_COMPLEXITY_LIMIT: ['OBJ 文件含过长的单行', '请在原厂软件重新导出标准 OBJ，或改用 STL / GLB / 带面的 PLY。修正后在“模型与文件”中上传新的输入版本。'],
  MODEL_COMPLEXITY_LIMIT: ['网格规模超过当前计算上限', 'GLB 和二进制 STL 最多处理 100 万三角面，其他格式最多 50 万三角面。二进制 STL 按精确坐标去重后计入 100 万顶点上限。超限时请保留原始扫描，另导出工作副本。'],
  PLY_POINT_CLOUD_REQUIRES_SURFACE_RECONSTRUCTION: ['此 PLY 是点云，尚无可修复的面', '请先在原厂软件重建曲面并导出三角网格。上传点云不等于已完成曲面重建。'],
  PLY_QUAD_MUST_BE_SIMPLE_CONVEX_PLANAR: ['PLY 四边面不符合当前解析条件', '请在原厂软件将凹面、扭曲面转换为三角面，再上传新版本。'],
  PLY_FACE_POLYGON_UNSUPPORTED: ['PLY 包含不支持的多边形', '请将多边形转换为三角面后重新导出，不能用不正确的拆面代替实际网格。'],
  EXTERNAL_GLB_RESOURCE_FORBIDDEN: ['GLB 引用了外部资源', '请将资源嵌入 GLB 后再上传。平台不会读取模型指定的外部地址。'],
  EXTERNAL_OBJ_RESOURCE_FORBIDDEN: ['OBJ需要配套资源', '请将一个OBJ、MTL及引用的PNG/JPEG打包为ZIP，或导出资源内嵌的GLB；平台不会读取模型指定的外部地址。'],
  STATIC_GLB_ONLY: ['当前 GLB 含动画或骨骼', '请另导出静态物品网格，当前流程不处理动画或骨骼变形。'],
  STATIC_GLB_TRIANGLES_REQUIRED: ['GLB 不是受支持的静态三角网格', '请在原厂软件三角化并导出静态 GLB。'],
  COMPRESSED_OR_REQUIRED_GLB_EXTENSION_UNSUPPORTED: ['GLB 使用了暂不支持的必需扩展', '请导出不依赖压缩或特殊扩展的静态 GLB，或使用 OBJ / STL。'],
  EMPTY_MODEL: ['文件没有可处理的网格', '请确认导出的文件包含有效顶点和三角面。原始文件仍保留，不会以示例模型代替。'],
  NO_OPEN_BOUNDARY: ['当前网格没有可补的开放边界', '网格闭合不代表真实物品完整；请人工检查缺损，不要强制套用补洞方法。'],
  BOUNDARY_SELECTION_REQUIRED: ['需要明确选择待修复边界', '请回到当前输入，选择并保存真实 REPAIR 边界后重新规划。功能开口应保留。'],
  BOUNDARY_NOT_FOUND: ['方案边界不属于当前输入', '输入或边界已变化，请基于当前版本重新分析、标记和规划。'],
  TARGET_NOT_SAVED_REPAIR_BOUNDARY: ['目标尚未保存为待修复边界', '先保存当前输入的 REPAIR 标记；OPENING 功能开口不能自动补洞。'],
  REPAIR_CONTEXT_REVISION_MISMATCH: ['修复上下文版本已变化', '重新读取选区与参考资料，核对后重新生成方案，不能复用旧批准。'],
  RADIAL_DEPENDENCIES_NOT_CONFIGURED: ['环向补全依赖尚未就绪', '请管理员为当前计算节点配置环向方法的可选依赖，再重新分析模型。'],
  FREEFORM_DEPENDENCIES_NOT_CONFIGURED: ['自由曲面依赖尚未就绪', '请管理员配置计算节点的radial可选依赖后重新分析；该依赖同时提供自由曲面拟合与约束三角化。'],
  CANDIDATE_LOCAL_PATCH_INTERSECTION: ['补片与邻面发生交叉', '候选未发布。请检查缺损范围与曲面先验，可在执行记录中依据此次检查生成改进草案，或补扫后建立新输入。'],
  CANDIDATE_EXPORT_ROUNDTRIP_CHECK_FAILED: ['候选导出后的网格检查未通过', 'GLB重新读取后出现拓扑或精度表示问题，候选未发布。请保留输入、检查采样尺度和算法适用性后重新规划。'],
  CONFIRMED_SYMMETRY_PLANE_REQUIRED: ['缺少明确确认的对称平面', '镜像修复需要人员核对具体平面；模型建议本身不能代替确认。'],
  MIRROR_OBSERVED_GEOMETRY_ASYMMETRIC: ['已观测几何不满足镜像前提', '请核对对称假设或转人工处理，不要为获得闭合网格改动原始几何。'],
  NO_RECOVERABLE_MIRRORED_PATCH: ['无法从已观测区域构造镜像补片', '当前信息不足以支持这条镜像路线，请增加依据或转人工处理。'],
  PATCH_REFINEMENT_BUDGET_EXCEEDED: ['补片计算超过当前预算', '请检查边界尺度与采样，核对局部方法是否适用；系统未发布未经检查的候选。'],
  GEOMETRY_TIMEOUT: ['几何计算超时', '检查模型规模、输入质量与执行资源，再决定是否手动重新分析或制定新方案。'],
  HARNESS_TIMEOUT: ['方案规划超时', '查看 Agent 运行台与服务连接。确认上次调用状态后，再手动发起新规划，避免重复调用。'],
  HARNESS_CONTEXT_CONSTRAINTS_NOT_ENFORCED: ['规划结果未满足保存的上下文约束', '请核对边界与人工参考后重新规划；该结果不能直接执行。'],
};
function failureDetails(raw: string | null | undefined): Omit<TaskFailureDescription, 'recovery' | 'recoveryLabel'> {
  const code=(raw??'').trim().slice(0,500), exact=Object.hasOwn(codes,code)?codes[code]:undefined;
  if(exact)return {code,title:exact[0],advice:exact[1]};
  if (/^ZIP_|^INVALID_OBJ_ZIP/.test(code))
    return { code, title: 'OBJ资源包校验未通过', advice: 'ZIP需包含一个OBJ及其MTL/PNG/JPEG相对引用资源。检查缺失文件、重复路径、加密或异常解压规模；修正后上传新源版本，不直接重试同一损坏资源包。' };
  if (/^OBJ_.*(MTL|MATERIAL|TEXTURE|PACKAGE|POLYGON)|^INVALID_OBJ_(MATERIAL|TEXCOORD|NORMAL)|^INVALID_OR_DUPLICATE_OBJ/.test(code))
    return { code, title: 'OBJ材质或资源引用不符合要求', advice: '将一个三角化OBJ、MTL及引用的PNG/JPEG打包为ZIP。补齐UV和材质引用，移除外链、透明及未支持的材质选项，再上传新源版本。' };
  if (/TEXTURE|TEXCOORD|^UV_|^MATERIAL_COUNT_LIMIT/.test(code))
    return { code, title: '贴图、UV或材质校验未通过', advice: '使用PNG/JPEG基础色贴图及有效UV；单张不超过8MiB/4096像素，独立贴图合计不超过32MiB，材质不超过32个。不支持的材质扩展应在导出前烘焙到基础色；请修正后上传新源版本。' };
  if (/^PREPROCESS_|^INVALID_PREPROCESSING/.test(code))
    return { code, title: '预处理未发布新的工作输入', advice: '核对当前网格诊断并减少处理范围。平滑或简化可能破坏拓扑时系统会拒绝；请在“版本与资料”调整参数后重新确认，旧输入与归档仍保留。' };
  if (/^RADIAL_/.test(code))
    return { code, title: '环向内外壳方法条件未满足', advice: '核对两条缺损边界的配对、已保存的待修复标记、完整环向观测、拟合残差与模型规模；不要将功能开口并入，也不要为得到候选而放宽条件。' };
  if (/^MULTI_BOUNDARY_/.test(code))
    return { code, title: '成组补片未通过检查', advice: '查看执行记录中的失败项，核对每条待修复边界及邻近曲面。若缺口紧邻其他表面或已超出计算预算，请补充扫描资料或改用人工建模。' };
  if (/^FREEFORM_|^INVALID_FREEFORM_/.test(code))
    return { code, title: '局部自由曲面检查未通过', advice: '检查目标是否为已保存的缺损边界、邻域是否足够且可展开为单值表面，并核对观测留出误差与补片预算。可依据检查提出新草案；复杂折叠、邻壳重叠或大面积缺失需补扫或人工建模。' };
  if (/^GLB_.*COMPLEXITY_LIMIT$/.test(code))
    return { code, title: 'GLB 网格规模超过计算上限', advice: '请检查展开所有场景实例后的三角面和顶点总量，另导出符合计算上限的工作副本。' };
  if (/^INVALID_GLB_|^GLB_/.test(code))
    return { code, title: 'GLB场景、变换或网格校验未通过', advice: '请导出静态三角网格与内嵌资源，检查变换矩阵、场景实例和面索引。动画、外链及暂不支持的材质扩展不能通过重新规划修复，需先修正输入。' };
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
export function describeTaskFailure(raw: string | null | undefined): TaskFailureDescription {
  const failure = failureDetails(raw), code = failure.code;
  const recovery: FailureRecovery = /^HARNESS_|^AI_|^MODEL_PROVIDER_|^DONOR_REGION_|^RADIAL_.*(PAIR|SAVED)|CONTEXT|BOUNDARY_SELECTION|TARGET_NOT_SAVED/.test(code) ? 'PLAN'
    : /^PREPROCESS_|^INVALID_PREPROCESSING/.test(code) ? 'WORKING_VERSION'
    : /^(ZIP_|OBJ_|PLY_|TEXTURE|TEXTURED_|UV_|GLB_|INVALID_(OBJ|GLB|TEXTURE)|MATERIAL_|EXTERNAL_|STATIC_|COMPRESSED_)/.test(code) ? 'INPUT'
    : 'ANALYSIS';
  const labels: Record<FailureRecovery, string> = {
    INPUT: '查看版本与资料 · 修正输入', ANALYSIS: '查看输入分析', PLAN: '回到修复目标与方案',
    WORKING_VERSION: '查看工作版本与预处理',
  };
  return { ...failure, recovery, recoveryLabel: labels[recovery] };
}

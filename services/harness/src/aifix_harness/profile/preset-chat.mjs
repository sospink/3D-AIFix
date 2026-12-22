/** In-process, text-only adapter for the existing Harness Web conversation runtime. */
import { readFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';

export const inject = ['llm'];
const provider = 'reform-preset';
const model = { provider, id: 'reform-preset-v1', name: 'RE:FORM · 预置演示', contextWindow: 32768 };

function numbers(v) {
  return Number.isSafeInteger(v) && v >= 0 ? v.toLocaleString('en-US') : '尚未测得';
}

export function reply(question, state = {}) {
  const q = question.trim();
  const paired = state.scanRole === 'joined';
  const torso = state.scanRole === 'torso';
  const arm = state.scanRole === 'arm';
  const stage = {
    ANALYZING: '网格正在分析，请等分析结束再确认选区。',
    REPAIRING: '计算节点正在处理，请在执行详情查看进度。',
    AWAITING_REVIEW: '候选已经生成，尚待评审核对。',
    ARCHIVED: '已采用并归档。可从归档中心核验文件和存证回执。',
    READY: '工作版本已就绪，可以检查选区和修复方案。',
    FAILED: '上次任务未通过，请先查看执行记录中的原因。',
    CANCELLED: '上次任务已取消，可返回工作台检查输入。',
  }[state.assetStatus] ?? '请在工作台选择一件已分析的资产。';
  const overview = paired ? '正面画面左侧是陶俑的右前臂。它来自客户的第二份实扫分件，已经按袖口位置配准，作为内置参考。'
    : torso ? '正面画面左侧缺的是陶俑的右前臂和手。客户单独扫描的前臂已经作为内置参考，无需再上传或手动拼接。'
    : arm ? '这是独立扫描的右前臂和手，位于陶俑正面画面的左侧。这份分件用于提供袖口、手指和握持通道的形状。'
    : '先在工作台检查缺口位置、用途和邻域形状。';
  const measures = Number.isSafeInteger(state.faceCount)
    ? `工作输入共 ${numbers(state.faceCount)} 个三角面，开放边 ${numbers(state.boundaryEdgeCount)} 条。` : '';
  const selection = Number.isInteger(state.selectedCount)
    ? `当前选区：修补 ${state.selectedCount} 处，保留 ${state.preservedCount} 处。` : '请逐项确认哪些是扫描缺损，哪些是原有开口。';
  const result = Number.isSafeInteger(state.resultEdges) && Number.isSafeInteger(state.patchFaces)
    ? `采用版本新增了 ${numbers(state.patchFaces)} 个补片面，开放边从 ${numbers(state.boundaryEdgeCount)} 条降至 ${numbers(state.resultEdges)} 条。${state.resultClosed ? '网格已闭合。' : ''}` : '';
  let next = '';
  if (state.assetStatus === 'ARCHIVED') {
    next = result;
  } else if (state.assetStatus === 'AWAITING_REVIEW') {
    next = '打开「检查」对照原件和修复候选，复核接缝与质量报告后再决定是否采用。';
  } else if (state.assetStatus === 'READY') {
    if (torso || arm) {
      next = (arm ? '请切换到已登记的 Mesh 1221 缺臂主体。' : '使用当前缺臂主体即可。')
        + '在主体的「方案」中点「Agent 识别并补全」，系统会按内置参考准备工作网格。核对范围后点「生成修复方案」和「确认并执行」，由本机计算节点实际补孔，再对比缺臂原件和修复候选。';
    } else if (paired) {
      next = `参考工作件有 ${numbers(state.openingCount)} 处扫描孔。${selection}核对后点「生成修复方案」，再点「确认并执行」。本机计算节点只对选中的孔补面，请保留指缝和握持通道。`;
    } else {
      next = state.watertight ? '网格已经闭合，不建议继续补面。请核对模型朝向和表面细节。'
        : `按当前测量结果选择可用方案。${selection}`;
    }
  }
  const aboutArm = (torso || paired || arm) && /[左右](手|边|侧|臂|前臂)|手|臂|袖|分件|参考件|配准|拼接/.test(q);
  if (/模型服务|离线|调用|联网|收费|tokenhub/i.test(q) || (!aboutArm && /预置/.test(q)))
    return '当前使用本地预置回复和方案模板。软件不请求云端大模型。几何计算、评审和归档仍然实际执行，区块链核验需要连接已配置的链服务。';
  if (/存证|区块|链上|哈希|溯源|回执/.test(q))
    return `${stage}\n\n打开「归档中心」中的存证记录，核对链上回执和归档文件，或复制交易哈希到「存证中心」查询。只有两项都匹配才说明归档与该回执一致。`;
  if (/展示|场景|配色|外观|动画|转台|材质/.test(q))
    return '从已采用的归档进入「开始创作」，先取景，再选材质、展示旋转和布景。最后在展厅复核镜头并发布。预置材质是展示效果，不改变修复原件。';
  if (/评审|验收|检查结果|归档|质量|精度|通过/.test(q))
    return `${stage}${result}\n\n对照输入与候选，检查新增补片、开放边、非流形边和原顶点位移，再复核导出件。${paired ? '重点检查右袖接合处和手指。' : ''}网格闭合不等于还原了实物原貌，尺寸精度需要独立标定。`;
  if (aboutArm || /下一步|上传|导入/.test(q))
    return [overview, next, stage].filter(Boolean).join('\n\n');
  if (/进度|状态|完成|哪一步|现在/.test(q)) return `${stage}\n\n${overview}${result || measures}`;
  if (/修复|补|方案|拼|断|臂|袖|手|识别|缺|选区|分析|陶俑|兵马俑|模型|网格|扫描/.test(q))
    return [overview + measures, next, stage].filter(Boolean).join('\n\n');
  return `${stage}\n\n可以问我「模型缺在哪里」「右臂怎么拼合」「如何评审」或「怎样核验存证」。对话只提供说明，执行和采用需在工作台确认。`;
}

export function apply(ctx) {
  ctx.llm.registerAdapter([provider], {
    providerInfo: () => ({id: provider, name: 'RE:FORM 预置演示'}),
    providerRetryPolicy: () => undefined,
    imageRequestPricing: () => undefined,
    imageRequestTarget: (_p, _m, image) => ({width: image.width, height: image.height, maxImageBytes: image.bytes, imageTargetBytes: image.bytes}),
    listModels: async () => [model],
    async resolveModel(route, id) {
      if (route !== provider || id !== model.id) throw Error('PRESET_ROUTE_REQUIRED');
      return model;
    },
    async prepareCall(route, id) {
      return {model: await this.resolveModel(route, id), stream: options => this.stream(options)};
    },
    async *stream(options) {
      // Harness also emits role=user for its own runtime context, after the real question.
      const last = options.messages.findLast(m => m.role === 'user' && (!m.source || m.source.kind === 'user'));
      const question = (last?.content ?? []).filter(b => b.type === 'text').map(b => b.text).join(' ');
      const context = JSON.parse(readFileSync(new URL('./preset-context.json',import.meta.url), 'utf8'));
      const text = '预置演示 · ' + reply(question, context);
      yield {type:'block-start',index:0,blockType:'text'};
      for (const chunk of text.match(/[\s\S]{1,9}/gu)) {
        if (options.signal?.aborted) return;
        yield {type:'text-delta',index:0,text:chunk};
        await pause(32);
      }
      yield {type:'block-end',index:0,block:{type:'text',text}};
      yield {type:'usage',usage:{inputTokens:0,outputTokens:0}};
      yield {type:'finish',reason:{kind:'stop'}};
    },
  });
}

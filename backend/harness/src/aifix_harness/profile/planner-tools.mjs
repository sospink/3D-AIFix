// Native ToolDefinition API, with no package resolution outside the bundled runtime.
export const name = 'reform-planner-tools';
export const inject = ['tools', 'llm'];

export function apply(ctx, config) {
  const allowed = new Set(['get_asset_analysis', 'get_repair_methods']);
  let calls = 0;
  let requests = 0;
  ctx.on('llm/stream', (_options, next) => {
    if (++requests > 4) throw new Error('Planning model-request limit reached');
    return next();
  });
  ctx.tools.guard(exec => {
    if (!allowed.has(exec.name)) return 'Tool is not permitted by RE:FORM';
    if (++calls > 8) return 'Planning tool-call limit reached';
  });
  const output = {
    schema: { type: 'object', additionalProperties: true },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
  };
  ctx.tools.register({
    name: 'get_asset_analysis',
    description: 'Read version-bound measured analysis, saved boundary roles, and user-provided reference metadata. Images are not visually analyzed; declared dimensions are not measurements.',
    parameters: {
      type: 'object', additionalProperties: false,
      required: ['asset_version_id'],
      properties: { asset_version_id: { type: 'string' } },
    },
    output,
    async execute(args) {
      if (!args || Object.keys(args).length !== 1 ||
          args.asset_version_id !== config.context.assetVersionId) {
        throw new Error('Input version is outside this task');
      }
      return {
        assetVersionId: config.context.assetVersionId,
        evidenceSource: config.context.evidenceSource,
        ...(typeof config.context.analysisSummary === 'string'
          ? { analysisSummary: config.context.analysisSummary } : {}),
        ...(config.context.analysis ? {analysis: config.context.analysis} : {}),
        ...(config.context.autoRecognition ? {autoRecognition: config.context.autoRecognition} : {}),
        selectionContext: config.context.selectionContext ?? {},
        references: config.context.references ?? [],
        ...(config.context.referenceConsistency
          ? {referenceConsistency: config.context.referenceConsistency} : {}),
      };
    },
  });
  ctx.tools.register({
    name: 'get_repair_methods',
    description: 'List registered experimental methods. No method executes a repair in this runner.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output,
    async execute(args) {
      if (!args || Object.keys(args).length !== 0) throw new Error('No parameters accepted');
      return { methods: config.methods, repairExecutionAvailable: false };
    },
  });
}

export const name = 'reform-vision-guard';
export const inject = ['tools', 'llm'];

export function apply(ctx) {
  let requests = 0;
  ctx.on('llm/stream', (_options, next) => {
    if (++requests > 1) throw new Error('Vision model-request limit reached');
    return next();
  });
  ctx.tools.guard(() => 'No tool execution is permitted in RE:FORM reference vision');
}

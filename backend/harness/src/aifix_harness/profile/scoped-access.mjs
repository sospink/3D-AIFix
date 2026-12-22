import { timingSafeEqual } from 'node:crypto';
import { appendFileSync, statSync } from 'node:fs';

export const inject = ['connection', 'connection.authentication', 'remoteAccess', 'workspaceRegistry', 'sessionPersistence', 'tools'];
const read = ['session/list','session/search','session/page','session/events','session/observeEvent','session/observeProjections','session/state','session/observeState','session/wait','session/follow','session/projections','session/control','workspace/follow','settings/describe','sessionStatus/follow','session/modelCatalog'];
// The preset console does not sync owner-only read receipts to project members.
const allowed = process.env.AIFIX_PROVIDER === 'reform-preset'
  ? read.filter(action => action !== 'sessionStatus/follow') : read;
const write = [...allowed, 'session/create','session/prompt','session/cancel','session/rename'];
export async function apply(ctx) {
  const token = Buffer.from(process.env.AIFIX_NATIVE_INTERNAL_SECRET);
  const adminProcess = process.env.AIFIX_CONSOLE_MODE === 'admin';
  const peers = new Map();
  ctx.connection.authentication.register({authenticate(request){
    const header = key => request.headers instanceof Headers ? request.headers.get(key) : request.headers?.[key];
    const raw = header('x-reform-console-internal');
    if (typeof raw !== 'string' || Buffer.byteLength(raw) !== token.length || !timingSafeEqual(token,Buffer.from(raw))) return;
    const access = header('x-reform-console-access'), actor = header('x-reform-console-actor');
    if (!['read','write','admin'].includes(access) || (access === 'admin') !== adminProcess || typeof actor !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(actor)) return;
    const key = `${access}:${actor}`;
    if (!peers.has(key)) peers.set(key,ctx.connection.createPeer({principal:access === 'admin' ? {kind:'owner'} : {kind:'reform-project',access,actor}}));
    return peers.get(key);
  }});
  if (adminProcess) return;
  // The runtime has one workspace and a physically separate persistence root. No member
  // can select a cwd or attachment, or reach a host tool through a model prompt.
  ctx.tools.guard(() => 'PROJECT_CONVERSATION_TEXT_ONLY');
  const ids = new Set((await ctx.sessionPersistence.list()).map(snapshot=>snapshot.header.id));
  ctx.on('session/created', session=>{ids.add(session.id);ctx.remoteAccess.invalidate();});
  const workdir = process.cwd();
  const workspace = ctx.workspaceRegistry.list().find(w=>w.path===workdir) ?? await ctx.workspaceRegistry.create(workdir);
  for (const id of ids) if (!workspace.sessionIds.includes(id)) await workspace.attachSession(id);
  // Importer publishes a catalog marker only after verified files became visible.
  // Reload permissions and workspace membership without stopping active native turns.
  let version = 0, syncing = false;
  ctx.effect(() => {
    const timer = setInterval(async () => {
      if (syncing) return;
      const next = statSync(process.env.AIFIX_CONSOLE_CATALOG, { throwIfNoEntry:false })?.mtimeMs ?? 0;
      if (next === version) return;
      syncing = true;
      try {
        for (const snapshot of await ctx.sessionPersistence.list()) {
          const id = snapshot.header.id;
          if (ids.has(id)) continue;
          await workspace.attachSession(id);
          ids.add(id);
        }
        ctx.remoteAccess.invalidate();
        version = next;
      } catch { /* Retry the unobserved revision next tick. */ }
      finally { syncing = false; }
    }, 1500);
    return () => clearInterval(timer);
  });
  ctx.remoteAccess.registerPolicy('reform-project', {
    bindings(principal){
      const actions=principal.access==='write'?write:allowed;
      const condition=({action,args})=>{
        const req=args?.request ?? args;
        if (req && action==='session/create' && ((req.cwd && req.cwd!==workdir) || (req.workspaceId && req.workspaceId!==workspace.id) || req.agentPreset)) return {kind:'deny',reason:'SCOPED_WORKSPACE_REQUIRED'};
        if (req && action==='session/prompt') {
          if (!Array.isArray(req.content) || req.content.length>16 || !req.content.every(p=>p.type==='text' && typeof p.text==='string' && p.text.length<=24000)) return {kind:'deny',reason:'TEXT_QUESTION_REQUIRED'};
          // Record the actor and client request ID, never prompt text or model secrets.
          // Authorization can be evaluated for multiple resources: audit records denote admission checks.
          appendFileSync(process.env.AIFIX_CONSOLE_AUDIT,JSON.stringify({actor:Buffer.from(principal.actor,'base64url').toString(),sessionId:req.sessionId,requestId:req.requestId,at:Date.now()})+'\n',{mode:0o600});
        }
        return {kind:'allow'};
      };
      const bind=(kind,id)=>({role:{name:`reform-${principal.access}-${kind}`,resource:kind,actions},resource:id?{kind,id}:{kind},condition});
      return [bind('global'),bind('workspace',workspace.id),...[...ids].map(id=>bind('session',id))];
    },
  });
}

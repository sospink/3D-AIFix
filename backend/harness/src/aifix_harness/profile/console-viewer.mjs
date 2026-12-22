import { timingSafeEqual } from 'node:crypto';

export const name = 'reform-console-viewer';
export const inject = [
  'connection', 'connection.authentication', 'remoteAccess', 'workspaceRegistry',
  'sessionPersistence', 'llm', 'tools',
];

export const READ_ACTIONS = Object.freeze([
  'session/list', 'session/search', 'session/page', 'session/events',
  'session/observeEvent', 'session/observeProjections', 'session/state',
  'session/observeState', 'session/wait', 'session/follow', 'session/projections',
  'session/control', 'workspace/follow',
  'settings/describe', 'sessionStatus/follow',
]);

export async function apply(ctx) {
  const secret = process.env.AIFIX_NATIVE_INTERNAL_SECRET;
  if (!secret || secret.length < 48) throw new Error('Console internal authentication missing');
  const expected = Buffer.from(secret);
  const principal = { kind: 'reform-console-viewer' };
  const peer = ctx.connection.createPeer({ principal });
  ctx.connection.authentication.register({
    authenticate(request) {
      const raw = request.headers instanceof Headers
        ? request.headers.get('x-reform-console-internal')
        : request.headers?.['x-reform-console-internal'];
      if (typeof raw !== 'string') return undefined;
      const actual = Buffer.from(raw);
      return actual.length === expected.length && timingSafeEqual(actual, expected)
        ? peer : undefined;
    },
  });
  // This process never creates or runs Agents. These guards are a second boundary
  // in addition to non-owner method authorization and the absence of credentials.
  ctx.on('llm/stream', () => { throw new Error('READ_ONLY_DIAGNOSTIC_CONSOLE'); });
  ctx.tools.guard(() => 'READ_ONLY_DIAGNOSTIC_CONSOLE');
  const snapshots = await ctx.sessionPersistence.list();
  const globals = { name: 'reform-diagnostic-global', resource: 'global', actions: READ_ACTIONS };
  const sessions = { name: 'reform-diagnostic-session', resource: 'session', actions: READ_ACTIONS };
  const workspaces = { name: 'reform-diagnostic-workspace', resource: 'workspace', actions: READ_ACTIONS };
  const bindings = [
    { role: globals, resource: { kind: 'global' } },
    ...snapshots.map(snapshot => ({
      role: sessions, resource: { kind: 'session', id: snapshot.header.id },
    })),
    ...ctx.workspaceRegistry.list().map(workspace => ({
      role: workspaces, resource: { kind: 'workspace', id: workspace.id },
    })),
  ];
  ctx.remoteAccess.registerPolicy(principal.kind, {
    bindings: () => bindings,
    explain: () => 'READ_ONLY_DIAGNOSTIC_CONSOLE',
  });
}

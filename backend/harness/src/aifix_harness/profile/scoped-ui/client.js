// Open a verified native history (or the latest persisted conversation on first
// entry). All rendering, input and navigation continue to use upstream services.
globalThis.__ModuleLoader__.load({
  id: '@reform/scoped-ui',
  factory(require) {
    const { createElement } = require('react');
    return { inject: ['uiWorkspace', 'sessions', 'workspaces', 'slots'], apply(ctx) {
      const baseline = globalThis.__DSH_REMOTE_ACCESS__;
      if (baseline?.owner === false && !baseline.grants.some(g => g.actions.includes('session/create'))) {
        ctx.slots.inject('conversation.composer.bar', () => ctx.slots.register({
          name: 'conversation.composer.bar', priority: -100,
        }, () => createElement('p', {role:'note',style:{padding:'12px 16px',color:'var(--text-secondary)'}},
          '共享修复记录只读。选择上方「资产咨询」可向 AI 提问。')));
      }
      const task = /^#task=([a-f0-9-]{36})$/i.exec(location.hash)?.[1];
      let opened = false;
      const focus = () => {
        if (opened || ctx.workspaces.list.getSnapshot().phase !== 'ready') return;
        const list = ctx.sessions.list.getSnapshot();
        if (list.phase !== 'ready') return;
        const id = task ? list.ids.find(id => id.startsWith(`plan-${task}-`)) : list.ids.find(id => !list.byId[id]?.blank) ?? list.ids[0];
        if (id) { opened = true; ctx.uiWorkspace.openSession(id); }
      };
      ctx.effect(() => {
        const a = ctx.sessions.list.subscribe(focus), b = ctx.workspaces.list.subscribe(focus);
        focus();
        return () => { a(); b(); };
      });
    } };
  },
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { apply as applyHost } from '../src/aifix_harness/profile/reform-brand/index.mjs';

test('product index branding changes chrome without rewriting bootstrap or session content', () => {
  let transform;
  let inject;
  applyHost({
    effect(effect) { assert.equal(typeof effect(), 'function'); },
    webServer: { tapIndex(fn) { transform = fn; return () => {}; } },
    on(name, handler) { assert.equal(name, 'webserver/index-inject'); inject = handler; },
  });
  const session = '<script>globalThis.session = {"title":"DeepSeek Harness historical task"}</script>';
  const html = transform('<html><head><title>DeepSeek Harness</title>' +
    '<link rel="icon" href="./favicon.ico"></head><body>' + session + '</body></html>');
  assert.match(html, /<title>RE:FORM Agent 运行台<\/title>/);
  assert.match(html, /href="\/brand\/favicon.svg"/);
  assert.ok(!html.includes('./favicon.ico'));
  assert.ok(html.includes(session), 'Historical content and runtime boot data stay untouched');
  const rows = [];
  inject(rows);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].placement, 'head');
  assert.equal(rows[0].kind, 'script');
});

test('native client composes the project logo into real brand slots with shared React', () => {
  let bundle;
  runInNewContext(readFileSync(new URL(
    '../src/aifix_harness/profile/reform-brand/client.js', import.meta.url), 'utf8'), {
    __ModuleLoader__: { load(value) { bundle = value; } },
  });
  assert.equal(bundle.id, '@reform/aifix-agent-brand');
  const plugin = bundle.factory(name => {
    assert.equal(name, 'react');
    return { createElement: (type, props, ...children) => ({ type, props, children }) };
  });
  const slots = new Map();
  plugin.apply({
    slots: {
      inject(_name, setup) {
        const result = setup();
        if (result && typeof result[Symbol.iterator] === 'function') [...result];
      },
      register(slot, component) { slots.set(slot.name, component); return () => {}; },
    },
  });
  assert.equal(slots.size, 6);
  const mark = slots.get('sidebar.brand.mark')({ size: 24 });
  assert.equal(mark.type, 'img');
  assert.equal(mark.props.src, '/brand/reform-mark.svg');
  assert.equal(mark.props.width, 24);
  const name = slots.get('sidebar.brand.name')();
  assert.equal(name.children[0].children[0], 'RE:FORM');
  assert.equal(name.children[1].children[0], 'AGENT');
  assert.equal(slots.get('conversation.hero.brand.mark')({ size: 34 }).props.width, 34);
});

test('read-only native views open persisted history without exposing creation or composer actions', () => {
  let bundle;
  runInNewContext(readFileSync(new URL(
    '../src/aifix_harness/profile/reform-brand/client.js', import.meta.url), 'utf8'), {
    __ModuleLoader__: { load(value) { bundle = value; } },
  });
  const plugin = bundle.factory(() => ({
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: () => ['', () => {}],
    useEffect: effect => effect(),
  }));
  const slots = new Map();
  const opened = [];
  plugin.apply({
    uiWorkspace: { openSession(id) { opened.push(id); } },
    slots: {
      inject(_name, setup) {
        const result = setup();
        if (result && typeof result[Symbol.iterator] === 'function') [...result];
      },
      register(slot, component) { slots.set(slot.name, component); return () => {}; },
    },
  });
  const snapshot = { phase: 'ready', ids: ['existing', 'blank'], byId: {
    existing: { id: 'existing', blank: false, displayTitle: '笔筒修复规划', updatedAt: 1796622517753 },
    blank: { id: 'blank', blank: true },
  } };
  const useSessions = select => select(snapshot);
  const picker = slots.get('conversation.hero.workspace')({ useSessions });
  const buttons = picker.children[3];
  assert.equal(buttons.length, 1);
  buttons[0].props.onClick();
  assert.deepEqual(opened, ['existing']);
  const notice = slots.get('conversation.composer.bar')({ useSessions });
  assert.equal(notice.type, 'section');
  assert.equal(notice.props['data-reform-console-ready'], 'true');
  assert.match(notice.children[0].children[0], /不新建会话或发送指令/);
  assert.equal(notice.children[1].type, 'details');
  assert.equal(notice.children[1].children[0].children[0], '查找其他规划记录');
  const inlinePicker = notice.children[1].children[1];
  assert.equal(inlinePicker.props.useSessions, useSessions);
  const home = slots.get('conversation.hero.frame');
  const originalHistory = { native: 'conversation' };
  assert.equal(home({ hero: false, children: originalHistory }), originalHistory);
  const empty = slots.get('conversation.hero.workspace')({
    useSessions: select => select({ phase: 'ready', ids: [], byId: {} }),
  });
  assert.match(empty.children[3].children[0], /暂无规划记录/);
});

test('task deep links focus one real session and business labels filter existing history', () => {
  let bundle;
  const task = '11111111-2222-3333-4444-555555555555';
  const id = 'plan-' + task + '-real';
  runInNewContext(readFileSync(new URL(
    '../src/aifix_harness/profile/reform-brand/client.js', import.meta.url), 'utf8'), {
    location: { hash: '#task=' + task },
    __REFORM_HISTORY_LABELS__: { [id]: { assetName: '青釉笔筒', projectName: '案上' } },
    __ModuleLoader__: { load(value) { bundle = value; } },
  });
  const plugin = bundle.factory(() => ({
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: () => ['青釉', () => {}], useEffect: effect => effect(),
  }));
  const slots = new Map(), opened = [];
  plugin.apply({
    uiWorkspace: { openSession(value) { opened.push(value); } },
    slots: {
      inject(_name, setup) { const value = setup(); if (value?.[Symbol.iterator]) [...value]; },
      register(slot, component) { slots.set(slot.name, component); return () => {}; },
    },
  });
  const useSessions = select => select({ phase: 'ready', ids: [id, 'other'], byId: {
    [id]: { id, blank: false, displayTitle: 'workspace', updatedAt: 1796622517753 },
    other: { id: 'other', blank: false, displayTitle: 'another', updatedAt: 1796622517753 },
  } });
  const picker = slots.get('conversation.hero.workspace')({ useSessions });
  assert.equal(picker.children[3].length, 1);
  assert.equal(picker.children[3][0].children[0].children[0], '青釉笔筒');
  slots.get('conversation.composer.bar')({ useSessions });
  assert.deepEqual(opened, [id]);
});

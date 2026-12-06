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
  assert.equal(slots.size, 3);
  const mark = slots.get('sidebar.brand.mark')({ size: 24 });
  assert.equal(mark.type, 'img');
  assert.equal(mark.props.src, '/brand/reform-mark.svg');
  assert.equal(mark.props.width, 24);
  const name = slots.get('sidebar.brand.name')();
  assert.equal(name.children[0].children[0], 'RE:FORM');
  assert.equal(name.children[1].children[0], 'AGENT');
  assert.equal(slots.get('conversation.hero.brand.mark')({ size: 34 }).props.width, 34);
});

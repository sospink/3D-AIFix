import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';

// The production caller supplies its own connection node; the unused default
// service indicator must not pull a browser API client into this SSR test.
const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.includes('/features/platform/PlatformConnection')) return {
    shortCircuit: true,
    url: 'data:text/javascript,' + encodeURIComponent('export function PlatformConnection(){ throw new Error("explicit connection node was ignored"); }'),
  };
  return nextResolve(specifier, context);
} });
const { TopNavBar } = await import('../../components/NavShell');
hooks.deregister();
test('business navigation has no current-time node and retains project, primary modules and action semantics', () => {
  const noop = () => undefined;
  const html = renderToStaticMarkup(<TopNavBar currentScreen="s08" currentProject="实际项目"
    projects={[{ id: 'p', name: '实际项目' }]} onSelectProject={noop} onNavigate={noop}
    onOpenCommandPalette={noop} onOpenHelp={noop} connection={<span>实际连接节点</span>}
    hrefForScreen={screen => '/?screen=' + screen} accountItems={[]} />);
  assert.doesNotMatch(html, /<time\b|当前时间|正在读取本机时间|kin-hd__clock|kin-hd__rule/);
  for (const expected of ['主模块导航', '实际项目', '工作空间', '资产库', '修复任务', '归档', '打开搜索与命令面板', '采集与接入', '实际连接节点']) {
    assert.ok(html.includes(expected), expected);
  }
});

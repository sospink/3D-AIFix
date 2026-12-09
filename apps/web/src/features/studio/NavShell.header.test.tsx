import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
import { roleNavigation } from '../../domain/roleNavigation';

// The production caller supplies its own connection node; the unused default
// service indicator must not pull a browser API client into this SSR test.
const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  // Vite owns stylesheet loading; this SSR contract checks rendered semantics.
  if (specifier.endsWith('.css')) return { shortCircuit: true, url: 'data:text/javascript,export default {}' };
  if (specifier.includes('/features/platform/PlatformConnection')) return {
    shortCircuit: true,
    url: 'data:text/javascript,' + encodeURIComponent('export function PlatformConnection(){ throw new Error("explicit connection node was ignored"); }'),
  };
  return nextResolve(specifier, context);
} });
const { TopNavBar } = await import('../../components/NavShell');
hooks.deregister();
test('business navigation retains brand and role categories without duplicate business shortcuts', () => {
  const noop = () => undefined;
  const groups = roleNavigation({ role: 'MEMBER', projectRole: 'OWNER', projectId: 'p', archived: false, assetId: 'a' });
  const html = renderToStaticMarkup(<TopNavBar currentProject="实际项目"
    loadProjects={async () => ({items:[],total:0,page:1,size:8})} onSelectProjectId={noop}
    groups={groups} route={{ page: 'studio', projectId: 'p', assetId: 'a' }} onNavigateRoute={noop}
    userBadge={{ initial: '林', name: '林工', role: '项目所有者' }}
    onOpenCommandPalette={noop} onOpenHome={noop} connection={<span>实际连接节点</span>} accountItems={[]} />);
  assert.doesNotMatch(html, /<time\b|当前时间|正在读取本机时间|kin-hd__clock|kin-hd__rule/);
  for (const expected of ['主模块导航', '实际项目', 'RE:FORM', '工作概览', '项目列表', '归档中心', '审计记录', '打开搜索与命令面板', '实际连接节点']) {
    assert.ok(html.includes(expected), expected);
  }
  assert.doesNotMatch(html, /aria-label="采集与接入"|团队用户管理|项目与工作空间菜单/);
});

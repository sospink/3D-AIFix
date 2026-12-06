import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { TaskFailureNotice } from '../production/TaskFailureNotice';
import { CommandPaletteModal } from '../../components/StudioModals';

test('failure feedback has an announced correction and a separate raw-code disclosure', () => {
  const html=renderToStaticMarkup(<TaskFailureNotice title="模型分析未完成" code="OBJ_LINE_COMPLEXITY_LIMIT" />);
  assert.match(html,/role="alert"/);assert.match(html,/OBJ 文件含过长的单行/);
  assert.match(html,/<details[^>]*><summary[^>]*>查看错误代码/);
  assert.match(html,/<code[^>]*>OBJ_LINE_COMPLEXITY_LIMIT/);
  assert.doesNotMatch(html,/<details[^>]*open/);
});
test('original command dialog keeps its visual structure and gives search and close controls accessible names', () => {
  const noop=()=>undefined;
  const html=renderToStaticMarkup(<CommandPaletteModal assets={[]} onClose={noop} onNavigate={noop}
    onSelectAssetAndNavigate={noop} actions={[{label:'资产库',hint:'授权模型',action:noop}]} />);
  assert.match(html,/role="dialog"/);assert.match(html,/aria-modal="true"/);
  assert.match(html,/aria-label="命令面板"/);
  assert.match(html,/aria-label="搜索项目、模型或操作"/);
  assert.match(html,/aria-label="关闭命令面板"/);
  assert.match(html,/资产库/);
});

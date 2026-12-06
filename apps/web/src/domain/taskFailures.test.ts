import test from 'node:test';
import assert from 'node:assert/strict';
import { describeTaskFailure } from './taskFailures';
import { menuItemIndex } from '../components/menuKeyboard';

test('menu navigation wraps, starts correctly and leaves Tab/ordinary keys native', () => {
  assert.equal(menuItemIndex('ArrowDown',-1,3),0);
  assert.equal(menuItemIndex('ArrowUp',-1,3),2);
  assert.equal(menuItemIndex('ArrowDown',2,3),0);
  assert.equal(menuItemIndex('ArrowUp',0,3),2);
  assert.equal(menuItemIndex('Home',2,3),0);
  assert.equal(menuItemIndex('End',0,3),2);
  assert.equal(menuItemIndex('ArrowDown',0,0),null);
  assert.equal(menuItemIndex('Tab',1,3),null);
  assert.equal(menuItemIndex('Enter',1,3),null);
});
test('line-limit and point-cloud failures explain corrective input instead of blind retry', () => {
  const obj=describeTaskFailure('OBJ_LINE_COMPLEXITY_LIMIT');
  assert.match(obj.title,/过长的单行/);assert.match(obj.advice,/新的输入版本/);
  const ply=describeTaskFailure('PLY_POINT_CLOUD_REQUIRES_SURFACE_RECONSTRUCTION');
  assert.match(ply.title,/点云/);assert.match(ply.advice,/先.*重建曲面/);
  assert.equal(obj.code,'OBJ_LINE_COMPLEXITY_LIMIT');
});
test('unknown failures retain diagnostic code and never promise automatic rerun or a candidate', () => {
  const unknown=describeTaskFailure('FUTURE_UNEXPECTED_ERROR');
  assert.equal(unknown.code,'FUTURE_UNEXPECTED_ERROR');
  assert.match(unknown.title,/未完成/);
  assert.match(unknown.advice,/手动/);
  assert.match(describeTaskFailure('HARNESS_EXECUTION_FAILED:RATE_LIMIT').advice,/上次调用结果/);
  assert.equal(describeTaskFailure(null).code,'');
  assert.equal(describeTaskFailure('constructor').title,'本次任务未完成');
  assert.equal(describeTaskFailure('X'.repeat(2000)).code.length,500);
});

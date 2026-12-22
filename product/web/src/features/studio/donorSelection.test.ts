import assert from 'node:assert/strict';
import test from 'node:test';
import { donorSelectionIssue } from './donorSelection';

test('the historical out-of-bounds donor is blocked while the known observed counterpart is accepted', () => {
  const bounds = { min: [-24,-16,-21.6], max: [21,81,21.6], center: [-1.5,32.5,0], dimensions: [45,97,43.2] };
  const issue = (point: number[], radius: number) => donorSelectionIssue(point, radius, 'X+', 0, bounds, [16,0,0]);
  assert.match(issue([-100,100,0], 1), /范围之外/);
  assert.match(issue([12,0,0], 1), /缺损侧/);
  assert.match(issue([-5,0,0], 1), /截面/);
  assert.equal(issue([-24,0,0], 1.5), '');
  assert.equal(donorSelectionIssue([24,0,0], 1.5, 'X-', 0, undefined, [-16,0,0]), '');
});

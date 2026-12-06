import React from 'react';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { InputQualityPanel } from '../analysis/InputQualityPanel';
import { automaticRepairBlocked, measuredValue } from '../analysis/analysisDiagnostics';
import type { MeshAnalysis } from '../production/types';

test('historical analysis does not invent zero diagnostics or a passed quality result', () => {
  const html = renderToStaticMarkup(<InputQualityPanel analysis={{} as MeshAnalysis} />);
  assert.match(html, /历史分析未记录/);
  assert.doesNotMatch(html, /输入存在阻止|重复三角面|已通过/);
  assert.equal(automaticRepairBlocked(null), false);
  assert.equal(measuredValue(Number.NaN), '未记录');
  assert.equal(measuredValue(null), '未记录');
});
test('explicit diagnostics independently gate automatic execution and remain visible outside details', () => {
  const analysis = { automaticRepairBlockers: [], diagnostics: [
    { code: 'DUPLICATE_FACES', severity: 'ERROR', count: 2, message: '发现双向重复三角面', blocksAutomaticRepair: true },
  ] } as unknown as MeshAnalysis;
  assert.equal(automaticRepairBlocked(analysis), true);
  const html=renderToStaticMarkup(<InputQualityPanel analysis={analysis} />);
  assert.match(html, /role="alert"/); assert.match(html, /需先处理/);
  assert.match(html, /发现双向重复三角面/);
  assert.equal(automaticRepairBlocked({ automaticRepairBlockers: ['BAD_INPUT'] } as MeshAnalysis), true);
});
test('unreferenced-point warning preserves repair eligibility and sampling stays distinct from scan accuracy', () => {
  const distribution={ min:1,p05:1,median:2,p95:3,max:4,mean:2 };
  const analysis = { source: {format:'ply'}, diagnostics: [
    {code:'UNUSED_VERTICES',severity:'WARNING',count:1,message:'未引用点仍保留',blocksAutomaticRepair:false},
  ], inputQuality: {referencedVertexCount:8,unusedVertexCount:1,duplicateFaceCount:0,sameWindingDuplicateFaceCount:0,
    opposedWindingDuplicateFaceGroupCount:0,edgeLengthMm:distribution,triangleAreaMm2:distribution} } as MeshAnalysis;
  assert.equal(automaticRepairBlocked(analysis), false);
  const html=renderToStaticMarkup(<InputQualityPanel analysis={analysis} />);
  assert.doesNotMatch(html,/role="alert"/);
  assert.match(html,/不代表扫描噪声、设备精度/);
  assert.match(html,/颜色、原始法线和自定义属性不保留/);
  assert.match(html,/边长中位数/);
});

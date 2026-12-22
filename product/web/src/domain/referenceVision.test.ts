import test from 'node:test';
import assert from 'node:assert/strict';
import { canQuoteVisionRequest, referenceVisionEnabled, readPendingVisionSubmission, readVisionNoteDraft, readVisualObservations, visualObservationExcerpt } from '../features/studio/referenceVision';
import type { ReferenceVisionCapability } from '../features/studio/referenceVisionTypes';
import type { RepairReference } from '../features/studio/contextTypes';
test('visual observations require bounded explicit uncertainty and limitation lists before display', () => {
  const source = { observations: ['可见红色表面'], uncertainties: [], limitations: ['单张图片不能说明不可见背面'] };
  const parsed = readVisualObservations(source)!;
  assert.deepEqual(parsed, source); parsed.observations.push('本机编辑');
  assert.equal(source.observations.length, 1);
  assert.equal(readVisualObservations({ ...source, observations: [] }), null);
  assert.equal(readVisualObservations({ ...source, limitations: [] }), null);
  assert.equal(readVisualObservations({ ...source, observations: ['x'.repeat(501)] }), null);
  assert.equal(readVisualObservations({ ...source, uncertainties: '并无不确定性' }), null);
});
test('suggestion excerpts remain local unverified text and never silently truncate lengthy observations', () => {
  const result = { observations: ['可见平面'], uncertainties: [], limitations: ['不能测量尺寸'] };
  assert.match(visualObservationExcerpt(result, 1600), /待人工核对/);
  assert.match(visualObservationExcerpt(result, 1600), /不是尺寸实测/);
  assert.throws(() => visualObservationExcerpt({ ...result, observations: ['x'.repeat(500), 'y'.repeat(500)] }, 200), /没有截断或保存/);
});
test('manual citation drafts cannot follow another request or source image and retain their original context revision', () => {
  const sourceSha256 = 'a'.repeat(64), requestId = 'request-a';
  const value = { requestId, sourceSha256, contextRevision: 7, title: '人工核对说明', description: '我愿意引用的文字' };
  assert.deepEqual(readVisionNoteDraft(JSON.stringify(value), requestId, sourceSha256), value);
  assert.equal(readVisionNoteDraft(JSON.stringify(value), 'request-b', sourceSha256), null);
  assert.equal(readVisionNoteDraft(JSON.stringify(value), requestId, 'b'.repeat(64)), null);
  assert.equal(readVisionNoteDraft(JSON.stringify({ ...value, contextRevision: -1 }), requestId, sourceSha256), null);
});
test('unknown submissions recover their original request key without restoring consent or generating a different call ID', () => {
  const input = { referenceId: 'image-a', sourceSha256: 'a'.repeat(64), revision: 9, idempotencyKey: crypto.randomUUID(), expectedProvider: 'proxy', expectedModel: 'model-a' };
  assert.deepEqual(readPendingVisionSubmission(JSON.stringify({ ...input, consent: true }), 'image-a'), input);
  assert.equal(readPendingVisionSubmission(JSON.stringify(input), 'image-b'), null);
  assert.equal(readPendingVisionSubmission(JSON.stringify({ ...input, idempotencyKey: '-'.repeat(36) }), 'image-a'), null);
  assert.equal(readPendingVisionSubmission(JSON.stringify({ ...input, expectedProvider: 'deepseek' }), 'image-a'), null);
  assert.equal(readPendingVisionSubmission(JSON.stringify({ ...input, expectedModel: '' }), 'image-a'), null);
});
test('image request availability is closed by default and requires the explicit enabled proxy image capability', () => {
  const capability: ReferenceVisionCapability = { enabled: true, available: true, provider: 'proxy', proxyImageSupported: true, model: 'test', reason: '', maxImageEdge: 768, maxThumbnailBytes: 393216, maxManualNoteChars: 1600 };
  assert.equal(referenceVisionEnabled(), false);
  assert.equal(referenceVisionEnabled({ ...capability, enabled: false }), false);
  assert.equal(referenceVisionEnabled({ ...capability, provider: 'deepseek' }), false);
  assert.equal(referenceVisionEnabled({ ...capability, proxyImageSupported: false }), false);
  assert.equal(referenceVisionEnabled(capability), true);
});
test('a visible image suggestion cannot be quoted after context, source hash, reference deletion or completion state changes', () => {
  const reference = { id: 'r', kind: 'IMAGE', file: { sha256: 'a'.repeat(64) } } as RepairReference;
  const request: NonNullable<Parameters<typeof canQuoteVisionRequest>[0]> = { referenceId: 'r', sourceSha256: 'a'.repeat(64), status: 'COMPLETED', applicable: true, appliedReferenceId: null, contextRevision: 7,
    result: { observations: ['可见红色'], uncertainties: [], limitations: ['非尺寸实测'] } };
  assert.equal(canQuoteVisionRequest(request, [reference], 7), true);
  assert.equal(canQuoteVisionRequest(request, [reference], 8), false);
  assert.equal(canQuoteVisionRequest(request, [], 7), false);
  assert.equal(canQuoteVisionRequest({ ...request, sourceSha256: 'b'.repeat(64) }, [reference], 7), false);
  assert.equal(canQuoteVisionRequest({ ...request, status: 'CANCELLED' }, [reference], 7), false);
  assert.equal(canQuoteVisionRequest({ ...request, appliedReferenceId: 'already-published' }, [reference], 7), false);
});

import type { AssetRecord } from '../production/types';
import { uploadLimitFor } from '../../domain/modelInputLimits';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomUuid } from '../../shared/runtime/browserCrypto';

export const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024;
export { MAX_MODEL_UPLOAD_BYTES as MAX_UPLOAD_BYTES } from '../../domain/modelInputLimits';
export interface UploadMetadata {
  projectId: string; name: string; filename: string; sizeBytes: number; sha256: string;
  units: 'mm' | 'cm' | 'm'; upAxis: 'Y' | 'Z';
  sourceType?: 'SCAN' | 'LOCAL_IMPORT';
}
export interface UploadSession extends UploadMetadata {
  id: string; status: 'OPEN' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED';
  chunkSizeBytes: number; chunkCount: number; uploadedBytes: number;
  uploadedChunks: { index: number; sizeBytes: number; sha256: string }[];
  assetId: string | null; taskId: string | null; createdAt: string; expiresAt: string; updatedAt: string;
}
export interface UploadDraft extends UploadMetadata {
  idempotencyKey: string; sessionId?: string; createdAt: string;
}
export interface UploadProgress {
  stage: 'HASHING' | 'CHECKING' | 'UPLOADING' | 'FINALIZING';
  uploadedBytes: number; totalBytes: number; completedChunks: number; chunkCount: number;
}
export interface UploadTransport {
  create: (metadata: UploadMetadata & { idempotencyKey: string }, signal: AbortSignal) => Promise<UploadSession>;
  get: (id: string, signal: AbortSignal) => Promise<UploadSession>;
  chunk: (id: string, index: number, file: Blob, sha256: string, signal: AbortSignal) => Promise<UploadSession>;
  complete: (id: string, signal: AbortSignal) => Promise<AssetRecord>;
}
export class UploadStateError extends Error {}
function checkAbort(signal: AbortSignal) { if (signal.aborted) throw new DOMException('上传已暂停', 'AbortError'); }
export async function sha256Blob(blob: Blob, signal: AbortSignal): Promise<string> {
  checkAbort(signal);
  const hash = sha256.create();
  try {
    for (let offset = 0; offset < blob.size; offset += 1024 * 1024) {
      checkAbort(signal);
      const bytes = await blob.slice(offset, offset + 1024 * 1024).arrayBuffer();
      checkAbort(signal);
      hash.update(new Uint8Array(bytes));
    }
    checkAbort(signal);
    return Array.from(hash.digest(), byte => byte.toString(16).padStart(2, '0')).join('');
  } finally {
    hash.destroy();
  }
}
export function sameUploadMetadata(a: UploadMetadata, b: UploadMetadata): boolean {
  return (['projectId', 'name', 'filename', 'sizeBytes', 'sha256', 'units', 'upAxis'] as const)
    .every(key => a[key] === b[key]) && (a.sourceType ?? 'LOCAL_IMPORT') === (b.sourceType ?? 'LOCAL_IMPORT');
}
export function assertUploadSession(session: UploadSession, metadata: UploadMetadata) {
  if (!sameUploadMetadata(session, metadata)) throw new UploadStateError('服务端会话与当前文件、单位或资产名称不一致。请取消此会话后重新开始。');
  if (session.chunkSizeBytes !== UPLOAD_CHUNK_BYTES || session.chunkCount !== Math.ceil(metadata.sizeBytes / UPLOAD_CHUNK_BYTES)) {
    throw new UploadStateError('上传会话分块信息异常，请刷新后重试。');
  }
  const indexes = new Set<number>();
  let bytes = 0;
  for (const chunk of session.uploadedChunks) {
    const expected = Math.min(UPLOAD_CHUNK_BYTES, metadata.sizeBytes - chunk.index * UPLOAD_CHUNK_BYTES);
    if (!Number.isInteger(chunk.index) || chunk.index < 0 || chunk.index >= session.chunkCount || indexes.has(chunk.index) ||
      chunk.sizeBytes !== expected || !/^[a-f0-9]{64}$/i.test(chunk.sha256)) throw new UploadStateError('服务端分块清单异常，请重新读取会话。');
    indexes.add(chunk.index); bytes += chunk.sizeBytes;
  }
  if (bytes !== session.uploadedBytes) throw new UploadStateError('服务端上传进度与分块清单不一致，请重试读取。');
}

/**
 * A retry always reads its saved session (or reuses the same creation key).
 * Aborting a browser request never destroys the server session, including an
 * uncertain complete response. Only an explicit user cancellation does that.
 */
export async function uploadResumable(options: {
  file: File;
  metadata: Omit<UploadMetadata, 'sha256' | 'sizeBytes' | 'filename'>;
  draft?: UploadDraft;
  findDraft?: (metadata: UploadMetadata) => UploadDraft | undefined;
  signal: AbortSignal;
  transport: UploadTransport;
  onDraft: (draft: UploadDraft) => void;
  onProgress: (progress: UploadProgress) => void;
}): Promise<AssetRecord> {
  const { file, signal, transport, onDraft, onProgress } = options;
  if (!file.size || file.size > uploadLimitFor(file.name)) throw new UploadStateError('文件为空或超过该格式的上传上限。');
  const chunkCount = Math.ceil(file.size / UPLOAD_CHUNK_BYTES);
  onProgress({ stage: 'HASHING', uploadedBytes: 0, totalBytes: file.size, completedChunks: 0, chunkCount });
  const metadata: UploadMetadata = { ...options.metadata, filename: file.name, sizeBytes: file.size, sha256: await sha256Blob(file, signal) };
  const old = options.draft ?? options.findDraft?.(metadata);
  if (old && !sameUploadMetadata(old, metadata)) throw new UploadStateError('所选文件内容或导入设置与待恢复会话不一致。请重新选择原文件，或取消原会话后重新开始。');
  const draft: UploadDraft = old ?? { ...metadata, idempotencyKey: randomUuid(), createdAt: new Date().toISOString() };
  // Save before POST: a lost create response must never generate a different key.
  onDraft(draft);
  onProgress({ stage: 'CHECKING', uploadedBytes: 0, totalBytes: file.size, completedChunks: 0, chunkCount });
  checkAbort(signal);
  let session = draft.sessionId ? await transport.get(draft.sessionId, signal) : await transport.create({ ...metadata, idempotencyKey: draft.idempotencyKey }, signal);
  assertUploadSession(session, metadata);
  onDraft({ ...draft, sessionId: session.id });
  if (session.status === 'CANCELLED' || session.status === 'EXPIRED') {
    throw new UploadStateError(session.status === 'EXPIRED' ? '上传会话已过期，请移除此记录后重新上传。' : '此上传会话已取消，请移除此记录后重新上传。');
  }
  if (session.status === 'COMPLETED') {
    checkAbort(signal);
    return transport.complete(session.id, signal);
  }
  const received = new Set(session.uploadedChunks.map(chunk => chunk.index));
  for (let index = 0; index < chunkCount; index++) {
    checkAbort(signal);
    onProgress({ stage: 'UPLOADING', uploadedBytes: session.uploadedBytes, totalBytes: file.size,
      completedChunks: received.size, chunkCount });
    if (received.has(index)) continue;
    const part = file.slice(index * UPLOAD_CHUNK_BYTES, Math.min(file.size, (index + 1) * UPLOAD_CHUNK_BYTES));
    const sha256 = await sha256Blob(part, signal);
    session = await transport.chunk(session.id, index, part, sha256, signal);
    assertUploadSession(session, metadata);
    if (session.status !== 'OPEN') throw new UploadStateError('上传会话状态已变化，请重新读取后继续。');
    received.clear(); session.uploadedChunks.forEach(chunk => received.add(chunk.index));
    if (!received.has(index)) throw new UploadStateError('本次分块尚未得到服务端确认，请重试。');
    onProgress({ stage: 'UPLOADING', uploadedBytes: session.uploadedBytes, totalBytes: file.size,
      completedChunks: received.size, chunkCount });
  }
  checkAbort(signal);
  onProgress({ stage: 'FINALIZING', uploadedBytes: session.uploadedBytes, totalBytes: file.size,
    completedChunks: received.size, chunkCount });
  return transport.complete(session.id, signal);
}

import { MAX_LOCAL_PREVIEW_BYTES } from '../../domain/modelInputLimits';
/** Same-origin API access. Authentication stays in the HttpOnly server session. */
const BASE = import.meta.env?.VITE_API_BASE_URL ?? '/api/v1';
export class ApiClientError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export function isServiceUnavailable(error: unknown): boolean {
  return error instanceof ApiClientError && (error.status === 0 || error.status >= 500)
    || error instanceof TypeError && /fetch|network|load failed/i.test(error.message);
}
export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const method = (init.method ?? 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrf = await apiRequest<{ headerName: string; token: string }>('/auth/csrf').catch(error => {
      if (isServiceUnavailable(error)) {
        throw new ApiClientError(0, 'REQUEST_NOT_SENT', '连接平台失败，请求尚未发送。恢复连接后可重试。');
      }
      throw error;
    });
    headers.set(csrf.headerName, csrf.token);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(BASE + path, { ...init, headers, credentials: 'same-origin' });
  } catch (error) {
    if (init.signal?.aborted || error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiClientError(0, 'SERVICE_UNAVAILABLE', '暂时无法连接服务，请稍后重试。');
  }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new ApiClientError(response.status, body?.error?.code ?? 'REQUEST_FAILED', body?.error?.message ?? '服务暂时不可用');
  return body.data as T;
}
/** Authenticated binary downloads must reject JSON/HTML errors before creating a file. */
export async function apiBlobRequest(path: string, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(BASE + path, { signal, credentials: 'same-origin' });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiClientError(response.status, body?.error?.code ?? 'REQUEST_FAILED', body?.error?.message ?? '归档包生成失败，请稍后重试。');
  }
  if (!/^application\/zip(?:;|$)/i.test(response.headers.get('Content-Type') ?? '')) {
    throw new Error('服务端未返回有效ZIP归档包，请刷新登录状态后重试。');
  }
  const blob = await response.blob();
  if (!blob.size) throw new Error('归档包为空，未开始下载。请重新生成。');
  return blob;
}

/** Preview geometry uses the same session/error boundary, never an arbitrary URL. */
export async function apiModelFile(id: string, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(BASE + `/files/${encodeURIComponent(id)}/content`, { signal, credentials: 'same-origin' });
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new Event('aifix:session-expired'));
    throw new ApiClientError(response.status, 'MODEL_READ_FAILED', '模型读取失败，请确认当前项目的候选文件权限。');
  }
  const limit = MAX_LOCAL_PREVIEW_BYTES;
  if (Number(response.headers.get('content-length')) > limit) throw new Error('模型超过100MB预览上限，请下载归档包查看。');
  const blob = await response.blob();
  if (!blob.size || blob.size > limit) throw new Error('模型为空或超过100MB预览上限。');
  return blob;
}

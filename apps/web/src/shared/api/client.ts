/** Same-origin API access. Authentication stays in the HttpOnly server session. */
const BASE = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';
export class ApiClientError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const method = (init.method ?? 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const csrf = await apiRequest<{ headerName: string; token: string }>('/auth/csrf');
    headers.set(csrf.headerName, csrf.token);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch(BASE + path, { ...init, headers, credentials: 'same-origin' });
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new ApiClientError(response.status, body?.error?.code ?? 'REQUEST_FAILED', body?.error?.message ?? '服务暂时不可用');
  return body.data as T;
}

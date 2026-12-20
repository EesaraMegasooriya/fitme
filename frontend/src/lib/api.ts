/**
 * Thin client for the FitMe API. All requests go to this origin's /api/*,
 * which Next.js proxies to the backend — cookies are first-party and httpOnly.
 */
export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, message: string, code = 'error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(method: string, url: string, body?: unknown, init: RequestInit = {}): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const isBlob = typeof Blob !== 'undefined' && body instanceof Blob;
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: body === undefined || isForm ? undefined : isBlob ? { 'Content-Type': (body as Blob).type } : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : isForm || isBlob ? (body as BodyInit) : JSON.stringify(body),
    ...init,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new ApiError(res.status, (data as { message?: string }).message || res.statusText || 'Request failed', (data as { error?: string }).error);
    if (res.status === 401 && typeof window !== 'undefined' && !url.startsWith('/api/auth/login') && !url.startsWith('/api/auth/register')) {
      // Session expired or revoked: clear the stale cookie first so the route guard doesn't bounce us back.
      const next = encodeURIComponent(window.location.pathname + window.location.search);
      fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' })
        // A full reload (not router.push) deliberately drops all cached user data.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        .finally(() => window.location.assign(`/sign-in?next=${next}`));
    }
    throw err;
  }
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  patch: <T>(url: string, body: unknown) => request<T>('PATCH', url, body),
  put: <T>(url: string, body: unknown) => request<T>('PUT', url, body),
  delete: <T>(url: string, body?: unknown) => request<T>('DELETE', url, body),
  upload: <T>(url: string, file: File | Blob, data: unknown) => {
    const form = new FormData();
    form.append('data', JSON.stringify(data));
    form.append('image', file);
    return request<T>('POST', url, form);
  },
};

export function errorMessage(err: unknown) {
  return err instanceof Error ? err.message : 'Something went wrong';
}

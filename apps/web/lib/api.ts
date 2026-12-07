import type { AuthSession, Failure, Resource } from '@repo/contracts';

const API_URL = process.env.NEXT_PUBLIC_API_BASE_URL ??
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
let accessToken: string | null = null;
let version = 0;
let refreshing: Promise<AuthSession> | null = null;
export const setSession = (session: AuthSession | null) => {
  version++;
  accessToken = session?.accessToken ?? null;
};

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly detail?: Failure['error'],
    public readonly retryAfter?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function apiRequest<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (typeof options.body === 'string') headers.set('Content-Type', 'application/json');
  const response = await fetch(`${API_URL.replace(/\/$/, '')}/${endpoint.replace(/^\//, '')}`, {
    ...options, headers, cache: 'no-store', referrerPolicy: 'no-referrer',
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => null) as Failure | null;
    throw new ApiError(response.status, failure?.error?.message ?? `API request failed: ${response.status}`,
      failure?.error, response.headers.get('Retry-After') ?? undefined);
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export const cookieRequest = <T>(endpoint: string, body?: unknown, bearer = false) =>
  apiRequest<T>(endpoint, {
    method: 'POST', body: body === undefined ? undefined : JSON.stringify(body), credentials: 'include',
    headers: { 'X-NaHere-CSRF': '1', ...(bearer && accessToken ? { Authorization: 'Bearer ' + accessToken } : {}) },
  });

export function refreshSession() {
  if (!refreshing) {
    const generation = version;
    refreshing = cookieRequest<Resource<AuthSession>>('auth/refresh')
      .catch(async (error: unknown) => {
        if (!(error instanceof ApiError) || error.status !== 409) throw error;
        await new Promise(resolve => setTimeout(resolve, 250));
        return cookieRequest<Resource<AuthSession>>('auth/refresh');
      })
      .then(({ data }) => {
        if (version === generation) setSession(data);
        return data;
      })
      .catch((error: unknown) => {
        if (version === generation) setSession(null);
        throw error;
      })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

export async function accountRequest<T>(endpoint: string, options: RequestInit = {}) {
  if (!accessToken) await refreshSession();
  const send = () => {
    const headers = new Headers(options.headers);
    headers.set('Authorization', 'Bearer ' + accessToken);
    return apiRequest<T>(endpoint, { ...options, headers, credentials: 'omit' });
  };
  const initial = accessToken;
  try { return await send(); }
  catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401 || options.signal?.aborted) throw error;
    if (accessToken === initial) await refreshSession();
    return send();
  }
}

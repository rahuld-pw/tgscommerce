import { track } from './activity';
import { createApiClient, type Schemas } from '@gk/api-client';
import { API_URL } from './config';
import { mem, setCartToken } from './store';

export type { Schemas };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

let onUnauthorized: (() => void) | null = null;
/** The session provider registers this: a 401 on an authenticated call signs the app out. */
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

export const api = createApiClient({ baseUrl: API_URL, getToken: () => mem.token });
api.use({
  onRequest({ request }) {
    if (mem.cartToken) request.headers.set('x-cart-token', mem.cartToken);
    return request;
  },
  onResponse({ response }) {
    if (response.status === 401 && mem.token) onUnauthorized?.();
    return response;
  },
});

type Result<T> = { data?: T; error?: unknown; response: Response };

function toError(status: number, error: unknown): ApiError {
  const e = (error as { error?: { code?: string; message?: string } } | undefined)?.error;
  if (status === 0) return new ApiError(0, 'offline', 'No connection. Check your internet.');
  return new ApiError(status, e?.code ?? 'error', e?.message ?? 'Something went wrong');
}

/** Await an api call and return its data, or throw ApiError. Saves a returned cart token. */
export async function call<T>(p: Promise<Result<T>>): Promise<T> {
  let r: Result<T>;
  try {
    r = await track(p);
  } catch {
    throw new ApiError(0, 'offline', 'No connection. Check your internet.');
  }
  if (r.error !== undefined || !r.response.ok) throw toError(r.response.status, r.error);
  const data = r.data as T;
  const ct = (data as { cartToken?: string | null } | undefined)?.cartToken;
  if (ct !== undefined) await setCartToken(ct);
  return data;
}

/** multipart/form-data POST (proof photos); openapi-fetch only does JSON here. */
export async function postForm<T>(path: string, form: FormData): Promise<T> {
  let res: Response;
  try {
    res = await track(
      fetch(`${API_URL}${path}`, {
        method: 'POST',
        body: form,
        headers: mem.token ? { Authorization: `Bearer ${mem.token}` } : {},
      }),
    );
  } catch {
    throw new ApiError(0, 'offline', 'No connection. Check your internet.');
  }
  const body = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    if (res.status === 401 && mem.token) onUnauthorized?.();
    throw toError(res.status, body);
  }
  return body as T;
}

export const errorText = (e: unknown) =>
  e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Something went wrong';

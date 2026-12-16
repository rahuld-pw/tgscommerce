import type { SendResult } from './types';

export interface Http {
  fetch: typeof fetch;
  timeoutMs: number;
}

export const defaultHttp = (): Http => ({ fetch: globalThis.fetch, timeoutMs: 15_000 });

/** POST JSON; maps transport and HTTP failures to a SendResult error (4xx permanent except 429). */
export async function postJson(
  h: Http,
  url: string,
  body: unknown,
  headers: Record<string, string>,
): Promise<{ ok: true; json: unknown } | Extract<SendResult, { ok: false }>> {
  let res: Response;
  try {
    res = await h.fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(h.timeoutMs),
    });
  } catch (e) {
    return { ok: false, permanent: false, error: `network: ${(e as Error).message}` };
  }
  const text = await res.text();
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok)
    return {
      ok: false,
      permanent: res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 408,
      error: `HTTP ${res.status}: ${text.slice(0, 300)}`,
    };
  return { ok: true, json };
}

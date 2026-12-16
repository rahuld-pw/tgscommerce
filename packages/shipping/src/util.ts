import { createHash, timingSafeEqual } from 'node:crypto';
import { ShippingProviderError, type ProviderName } from './types';

export const rupees = (paise: number) => Math.round(paise) / 100;

export function safeEqual(a: string | null | undefined, b: string): boolean {
  if (!a || !b) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export const sha = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 32);

/** IST "YYYY-MM-DD HH:mm" → Date (providers send local times without a zone). */
export function istDate(s: string | null | undefined): Date {
  if (!s) return new Date(Number.NaN);
  const t = s.trim();
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(t)) return new Date(t);
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)/.exec(t);
  if (m) return new Date(`${m[1]}T${m[2]!.length === 5 ? `${m[2]}:00` : m[2]}+05:30`);
  // "15 12 2026 10:30:00" / "15-12-2026 10:30" (day first)
  const d = /^(\d{2})[ -/](\d{2})[ -/](\d{4})[ T]?(\d{2}:\d{2}(?::\d{2})?)?/.exec(t);
  if (d) {
    const time = d[4] ? (d[4].length === 5 ? `${d[4]}:00` : d[4]) : '00:00:00';
    return new Date(`${d[3]}-${d[2]}-${d[1]}T${time}+05:30`);
  }
  return new Date(t);
}

export interface Http {
  fetch: typeof fetch;
  timeoutMs: number;
  provider: ProviderName;
}

export async function httpJson<T>(
  h: Http,
  url: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const { json, ...rest } = init;
  let res: Response;
  try {
    res = await h.fetch(url, {
      ...rest,
      headers: {
        accept: 'application/json',
        ...(json !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(rest.headers as Record<string, string> | undefined),
      },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      signal: AbortSignal.timeout(h.timeoutMs),
    });
  } catch (e) {
    throw new ShippingProviderError(
      `${h.provider}: ${(e as Error).message || 'network error'}`,
      undefined,
      h.provider,
    );
  }
  const text = await res.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    const m =
      body && typeof body === 'object' && 'message' in body
        ? String((body as { message: unknown }).message)
        : '';
    const msg = m || `${h.provider} ${new URL(url).pathname} failed (${res.status})`;
    throw new ShippingProviderError(msg, res.status, h.provider);
  }
  return body as T;
}

export async function httpBytes(h: Http, url: string): Promise<Uint8Array> {
  const res = await h.fetch(url, { signal: AbortSignal.timeout(h.timeoutMs) }).catch((e) => {
    throw new ShippingProviderError(
      `${h.provider}: ${(e as Error).message}`,
      undefined,
      h.provider,
    );
  });
  if (!res.ok)
    throw new ShippingProviderError(
      `label download failed (${res.status})`,
      res.status,
      h.provider,
    );
  return new Uint8Array(await res.arrayBuffer());
}

import { isIP } from 'node:net';

interface HeaderReader {
  get(name: string): string | null;
}

/**
 * The client's IP for rate limits and audit rows (DECISIONS D-097).
 *
 * `X-Real-IP` first: Vercel sets it to the connecting client and the VPS Caddyfile sets it from
 * the TCP peer, overwriting anything the client sent. Without it, the LAST `X-Forwarded-For`
 * entry is used: that one was added by the proxy in front of us, while earlier entries come from
 * the client and can be forged to dodge per-IP limits. Values that are not IP addresses are
 * ignored.
 */
export function clientIpFromHeaders(h: HeaderReader): string | null {
  const real = h.get('x-real-ip')?.trim();
  if (real && isIP(real)) return real;
  const xff = h
    .get('x-forwarded-for')
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const last = xff?.at(-1);
  return last && isIP(last) ? last : null;
}

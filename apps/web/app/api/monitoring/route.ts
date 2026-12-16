import { sentryTunnelTarget } from '@/server/sentry-tunnel';

/**
 * Sentry tunnel for the browser SDK (D-101). Forwards an envelope only when its DSN is the one
 * this deployment is configured with, so the route cannot be used as an open proxy.
 */
const MAX_BYTES = 512 * 1024;

export async function POST(req: Request): Promise<Response> {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return new Response(null, { status: 404 });
  const length = Number(req.headers.get('content-length') ?? 0);
  if (length > MAX_BYTES) return new Response(null, { status: 413 });
  const body = await req.text();
  if (body.length > MAX_BYTES) return new Response(null, { status: 413 });
  const target = sentryTunnelTarget(body, dsn);
  if (!target) return new Response(null, { status: 400 });
  try {
    const res = await fetch(target, {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/x-sentry-envelope' },
      signal: AbortSignal.timeout(5_000),
    });
    return new Response(null, { status: res.ok ? 200 : 502 });
  } catch {
    return new Response(null, { status: 502 });
  }
}

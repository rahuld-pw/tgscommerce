import { NextResponse } from 'next/server';
import { handoffRequestSchema } from '@gk/validators';
import { apiError, handleApiError, parseJson } from '@/server/api';
import { authService, sessionToken } from '@/server/auth';
import { env } from '@/server/env';

export const dynamic = 'force-dynamic';

/**
 * Mobile → web sign-in for one page (checkout payment or an order page): returns a URL with a
 * one-time code valid for 2 minutes (D-085). The session token never goes in a URL.
 */
export async function POST(req: Request) {
  const body = await parseJson(req, handoffRequestSchema);
  if (body instanceof Response) return body;
  const token = await sessionToken();
  if (!token) return apiError(401, 'unauthenticated');
  try {
    const h = await authService().createHandoff(token, body.next);
    const url = new URL('/auth/handoff', env().APP_URL);
    url.searchParams.set('code', h.code);
    return NextResponse.json(
      { url: url.toString(), expiresAt: h.expiresAt.toISOString() },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    return handleApiError(e);
  }
}

import { NextResponse } from 'next/server';
import { authService, setSessionCookie } from '@/server/auth';

export const dynamic = 'force-dynamic';

/**
 * Redeem a mobile handoff code: set the web session cookie for the same session and go to the
 * page the app asked for. A used or expired code goes to the login page. `gk_app=1` lets pages
 * offer a "Back to the app" link (D-085).
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const r = await authService().redeemHandoff(url.searchParams.get('code') ?? '');
  if (!r) return NextResponse.redirect(new URL('/login', url), 303);
  await setSessionCookie(r.token, r.expiresAt);
  const res = NextResponse.redirect(new URL(r.nextPath, url), 303);
  res.cookies.set('gk_app', '1', { path: '/', sameSite: 'lax', maxAge: 3600 });
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('Referrer-Policy', 'no-referrer');
  return res;
}

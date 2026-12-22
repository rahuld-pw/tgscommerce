import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE } from '@gk/auth/session-cookie';

/**
 * Cheap gate for panel routes: no session cookie → redirect to the staff login. Real authorisation
 * (session validity, roles, store scope) happens in each panel layout and in every action/route.
 */
export function proxy(request: NextRequest) {
  if (!request.cookies.get(SESSION_COOKIE)) {
    const url = request.nextUrl.clone();
    url.pathname = '/staff/login';
    url.search = `?next=${encodeURIComponent(request.nextUrl.pathname)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*', '/store/:path*', '/agent/:path*', '/partner/:path*'],
};

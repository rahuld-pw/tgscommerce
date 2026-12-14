import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import {
  type AuthService,
  type SessionUser,
  SESSION_COOKIE,
  createAuthProvider,
  createAuthService,
  hasAnyRole,
  panelAccess,
} from '@gk/auth';
import type { AppRole } from '@gk/validators';
import { db } from './db';
import { env } from './env';

const g = globalThis as unknown as { __gkAuth?: AuthService };

export function authService(): AuthService {
  if (!g.__gkAuth) {
    const e = env();
    g.__gkAuth = createAuthService({
      db: db(),
      provider: createAuthProvider(e, db()),
      sessionSecret: e.SESSION_SECRET,
    });
  }
  return g.__gkAuth;
}

/** Bearer token (mobile) takes precedence over the session cookie (web). */
export async function sessionToken(): Promise<string | null> {
  const h = await headers();
  const authz = h.get('authorization');
  if (authz?.toLowerCase().startsWith('bearer ')) return authz.slice(7).trim();
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

/** Current user for this request (memoised per request). */
export const currentUser = cache(async (): Promise<SessionUser | null> => {
  // Read the request first: this marks the route dynamic before any env/DB access, so
  // `next build` never needs runtime secrets.
  const token = await sessionToken();
  if (!token) return null;
  return authService().getSessionUser(token);
});

export async function clientInfo() {
  const h = await headers();
  return {
    ip: h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? h.get('x-real-ip') ?? null,
    userAgent: h.get('user-agent'),
  };
}

/** For pages: redirect to login when signed out. */
export async function requireUser(nextPath = '/account'): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  return user;
}

/** For pages: require one of the roles, else show the forbidden page. */
export async function requireRole(
  roles: readonly AppRole[],
  nextPath: string,
): Promise<SessionUser> {
  const user = await requireUser(nextPath);
  if (!hasAnyRole(user, roles)) redirect('/forbidden');
  return user;
}

export async function requirePanel(
  panel: 'admin' | 'store' | 'agent',
  nextPath: string,
): Promise<SessionUser> {
  const user = await requireUser(nextPath);
  if (!panelAccess(user)[panel]) redirect('/forbidden');
  return user;
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

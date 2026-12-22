import 'server-only';
import { randomUUID } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import {
  type AuthService,
  type SessionUser,
  SESSION_COOKIE,
  createAuthProvider,
  clientIpFromHeaders,
  createAuthService,
  hasAnyRole,
  type OtpDelivery,
  panelAccess,
} from '@gk/auth';
import { logger } from '@gk/logger';
import type { AppRole } from '@gk/validators';
import { t } from '@/lib/i18n';
import { db } from './db';
import { env } from './env';
import { providers } from './services';

const g = globalThis as unknown as {
  __gkAuth?: AuthService;
  __gkAuthProvider?: ReturnType<typeof createAuthProvider>;
};

/**
 * Login codes of the app auth provider go out at once through the email / SMS sender that
 * Admin → Integrations (or the env) configures; never through the outbox, never logged in
 * production. The fake senders only exist outside production: there the code is logged.
 */
const deliverLoginCode: OtpDelivery = async ({ channel, to, code }) => {
  const { notifier, env: e } = await providers();
  const sender = notifier.sender(channel);
  if (!sender) throw new Error(`no ${channel} provider is set up`);
  if (sender.provider === 'fake') {
    if (e.NODE_ENV === 'production') throw new Error(`no ${channel} provider is set up`);
    logger.warn(`[dev] login code for ${to}: ${code}`);
    return;
  }
  const fill = (s: string) => s.replaceAll('{code}', code);
  const r = await sender.send({
    id: randomUUID(),
    channel,
    to,
    subject: channel === 'email' ? fill(t.auth.codeEmailSubject) : null,
    body: fill(channel === 'email' ? t.auth.codeEmailBody : t.auth.codeSms),
    templateId: channel === 'sms' ? (e.MSG91_OTP_TEMPLATE_ID ?? null) : null,
    vars: [['otp', code]],
  });
  if (!r.ok) throw new Error(`login code not sent: ${r.error}`);
};

/** The login provider itself (admin user management creates identities through it). */
export function authProvider() {
  g.__gkAuthProvider ??= createAuthProvider(env(), db(), deliverLoginCode);
  return g.__gkAuthProvider;
}

export function authService(): AuthService {
  if (!g.__gkAuth) {
    g.__gkAuth = createAuthService({
      db: db(),
      provider: authProvider(),
      sessionSecret: env().SESSION_SECRET,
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
    ip: clientIpFromHeaders(h),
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
  panel: 'admin' | 'store' | 'agent' | 'partner',
  nextPath: string,
): Promise<SessionUser> {
  const user = await currentUser();
  // Panels have their own sign-in page; the shopper login does not offer passwords.
  if (!user) redirect(`/staff/login?next=${encodeURIComponent(nextPath)}`);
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

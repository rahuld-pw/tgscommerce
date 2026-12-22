import { createHash, randomBytes } from 'node:crypto';
import {
  and,
  type Database,
  eq,
  isNull,
  rateLimit,
  rateLimitStatus,
  schema,
  sql,
  writeAudit,
} from '@gk/db';
import { emailSchema, phoneSchema, passwordLoginInput } from '@gk/validators';
import { SESSION_TTL_DAYS, signSessionToken, verifySessionToken } from './session';
import {
  AuthError,
  type AuthProvider,
  type RoleGrant,
  type SessionUser,
  type VerifiedIdentity,
} from './types';

export interface AuthServiceOptions {
  db: Database;
  provider: AuthProvider;
  sessionSecret: string;
}

export interface ClientInfo {
  client?: 'web' | 'mobile';
  ip?: string | null;
  userAgent?: string | null;
}

export interface IssuedSession {
  token: string;
  expiresAt: Date;
  user: SessionUser;
}

/**
 * OTP send: 5 per phone per 15 min, 20 per IP per hour (every send costs an SMS).
 * Verify / password: 10 FAILED attempts per phone/email per 15 min (successes don't count), and
 * 50 failed attempts per IP per hour across all phones/emails (stops spraying many accounts).
 */
const LIMITS = {
  otpPerPhone: { limit: 5, window: 900 },
  otpPerIp: { limit: 20, window: 3600 },
  verifyPerPhone: { limit: 10, window: 900 },
  passwordPerEmail: { limit: 10, window: 900 },
  failuresPerIp: { limit: 50, window: 3600 },
};

const HANDOFF_TTL_MS = 2 * 60_000;
/** Pages the app may open signed in: checkout payment and order pages only. */
const HANDOFF_PATH = /^\/(checkout\/pay\/[0-9a-f-]{36}|orders\/GK-\d{6}-\d{5,})$/;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export function createAuthService(opts: AuthServiceOptions) {
  const { db, provider, sessionSecret } = opts;

  async function limit(key: string, l: { limit: number; window: number }) {
    const r = await rateLimit(db, key, l.limit, l.window);
    if (!r.allowed) throw new AuthError('rate_limited', undefined, r.retryAfter);
  }

  /** Refuse if too many recent failures; count a failure only when `attempt` throws. */
  async function limitFailures<T>(
    key: string,
    l: { limit: number; window: number },
    attempt: () => Promise<T>,
  ): Promise<T> {
    const status = await rateLimitStatus(db, key, l.limit, l.window);
    if (!status.allowed) throw new AuthError('rate_limited', undefined, status.retryAfter);
    try {
      return await attempt();
    } catch (err) {
      if (
        err instanceof AuthError &&
        (err.code === 'invalid_otp' || err.code === 'invalid_credentials')
      ) {
        await rateLimit(db, key, l.limit, l.window);
      }
      throw err;
    }
  }

  async function loadRoles(userId: string): Promise<RoleGrant[]> {
    const rows = await db
      .select({
        role: schema.userRoles.role,
        locationId: schema.userRoles.locationId,
        schoolId: schema.userRoles.schoolId,
      })
      .from(schema.userRoles)
      .where(eq(schema.userRoles.userId, userId));
    return rows;
  }

  /** Make sure a profiles row exists for the identity and keep phone/email in sync. */
  async function upsertProfile(identity: VerifiedIdentity) {
    const [row] = await db
      .insert(schema.profiles)
      .values({ id: identity.userId, phone: identity.phone ?? null, email: identity.email ?? null })
      .onConflictDoUpdate({
        target: schema.profiles.id,
        set: {
          phone: sql`coalesce(${identity.phone ?? null}, ${schema.profiles.phone})`,
          email: sql`coalesce(${identity.email ?? null}, ${schema.profiles.email})`,
        },
      })
      .returning();
    return row!;
  }

  async function issueSession(
    identity: VerifiedIdentity,
    info: ClientInfo,
  ): Promise<IssuedSession> {
    const profile = await upsertProfile(identity);
    if (profile.isBlocked) throw new AuthError('blocked');
    const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86_400_000);
    const [session] = await db
      .insert(schema.authSessions)
      .values({
        userId: profile.id,
        client: info.client ?? 'web',
        ip: info.ip ?? null,
        userAgent: info.userAgent?.slice(0, 300) ?? null,
        expiresAt,
      })
      .returning();
    await writeAudit(db, {
      actorType: 'user',
      actorId: profile.id,
      action: 'auth.login',
      entityType: 'auth_session',
      entityId: session!.id,
      ip: info.ip ?? null,
      userAgent: info.userAgent ?? null,
    });
    const token = await signSessionToken(
      sessionSecret,
      { sub: profile.id, sid: session!.id },
      expiresAt,
    );
    return {
      token,
      expiresAt,
      user: {
        userId: profile.id,
        sessionId: session!.id,
        phone: profile.phone,
        email: profile.email,
        fullName: profile.fullName,
        roles: await loadRoles(profile.id),
      },
    };
  }

  return {
    provider,

    async requestOtp(rawPhone: string, info: ClientInfo = {}) {
      const parsed = phoneSchema.safeParse(rawPhone);
      if (!parsed.success) throw new AuthError('invalid_phone');
      await limit(`otp:phone:${parsed.data}`, LIMITS.otpPerPhone);
      if (info.ip) await limit(`otp:ip:${info.ip}`, LIMITS.otpPerIp);
      await provider.requestPhoneOtp(parsed.data);
      return { phone: parsed.data };
    },

    async verifyOtp(rawPhone: string, otp: string, info: ClientInfo = {}) {
      const parsed = phoneSchema.safeParse(rawPhone);
      if (!parsed.success) throw new AuthError('invalid_phone');
      if (!/^\d{6}$/.test(otp)) throw new AuthError('invalid_otp');
      const identity = await limitFailures(
        `otp-verify:phone:${parsed.data}`,
        LIMITS.verifyPerPhone,
        () =>
          info.ip
            ? limitFailures(`auth-fail:ip:${info.ip}`, LIMITS.failuresPerIp, () =>
                provider.verifyPhoneOtp(parsed.data, otp),
              )
            : provider.verifyPhoneOtp(parsed.data, otp),
      );
      return issueSession(identity, info);
    },

    /** Email login code (customers and staff). Same limits as phone codes, keyed by address. */
    async requestEmailOtp(rawEmail: string, info: ClientInfo = {}) {
      const parsed = emailSchema.safeParse(rawEmail);
      if (!parsed.success) throw new AuthError('invalid_email');
      await limit(`otp:email:${parsed.data}`, LIMITS.otpPerPhone);
      if (info.ip) await limit(`otp:ip:${info.ip}`, LIMITS.otpPerIp);
      await provider.requestEmailOtp(parsed.data);
      return { email: parsed.data };
    },

    async verifyEmailOtp(rawEmail: string, otp: string, info: ClientInfo = {}) {
      const parsed = emailSchema.safeParse(rawEmail);
      if (!parsed.success) throw new AuthError('invalid_email');
      if (!/^\d{6}$/.test(otp)) throw new AuthError('invalid_otp');
      const identity = await limitFailures(
        `otp-verify:email:${parsed.data}`,
        LIMITS.verifyPerPhone,
        () =>
          info.ip
            ? limitFailures(`auth-fail:ip:${info.ip}`, LIMITS.failuresPerIp, () =>
                provider.verifyEmailOtp(parsed.data, otp),
              )
            : provider.verifyEmailOtp(parsed.data, otp),
      );
      return issueSession(identity, info);
    },

    async loginWithPassword(email: string, password: string, info: ClientInfo = {}) {
      const parsed = passwordLoginInput.safeParse({ email, password });
      if (!parsed.success) throw new AuthError('invalid_credentials');
      const identity = await limitFailures(
        `pw:email:${parsed.data.email}`,
        LIMITS.passwordPerEmail,
        () =>
          info.ip
            ? limitFailures(`auth-fail:ip:${info.ip}`, LIMITS.failuresPerIp, () =>
                provider.signInWithPassword(parsed.data.email, parsed.data.password),
              )
            : provider.signInWithPassword(parsed.data.email, parsed.data.password),
      );
      return issueSession(identity, info);
    },

    /** Resolve a session token to a live user (signature, expiry, not revoked, not blocked). */
    async getSessionUser(token: string | null | undefined): Promise<SessionUser | null> {
      if (!token) return null;
      const claims = await verifySessionToken(sessionSecret, token);
      if (!claims) return null;
      const rows = await db
        .select({ session: schema.authSessions, profile: schema.profiles })
        .from(schema.authSessions)
        .innerJoin(schema.profiles, eq(schema.profiles.id, schema.authSessions.userId))
        .where(
          and(
            eq(schema.authSessions.id, claims.sid),
            eq(schema.authSessions.userId, claims.sub),
            isNull(schema.authSessions.revokedAt),
            sql`${schema.authSessions.expiresAt} > now()`,
          ),
        )
        .limit(1);
      const row = rows[0];
      if (!row || row.profile.isBlocked) return null;
      return {
        userId: row.profile.id,
        sessionId: row.session.id,
        phone: row.profile.phone,
        email: row.profile.email,
        fullName: row.profile.fullName,
        roles: await loadRoles(row.profile.id),
      };
    },

    async logout(token: string | null | undefined) {
      if (!token) return;
      const claims = await verifySessionToken(sessionSecret, token);
      if (!claims) return;
      await db
        .update(schema.authSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(schema.authSessions.id, claims.sid), isNull(schema.authSessions.revokedAt)));
    },

    /**
     * Mobile → web: a one-time code (2 minutes) for the caller's own session, redeemable once
     * at /auth/handoff to set the web cookie and land on `nextPath` (D-085).
     */
    async createHandoff(token: string | null | undefined, nextPath: string) {
      const claims = token ? await verifySessionToken(sessionSecret, token) : null;
      if (!claims) throw new AuthError('unauthenticated');
      if (!HANDOFF_PATH.test(nextPath)) throw new AuthError('forbidden');
      const code = randomBytes(24).toString('base64url');
      const expiresAt = new Date(Date.now() + HANDOFF_TTL_MS);
      await db.insert(schema.authHandoffs).values({
        codeHash: sha256(code),
        sessionId: claims.sid,
        nextPath,
        expiresAt,
      });
      return { code, expiresAt };
    },

    /** Use a handoff code: a token for the same (still live) session, and where to go. */
    async redeemHandoff(code: string) {
      if (!/^[A-Za-z0-9_-]{20,64}$/.test(code)) return null;
      const [h] = await db
        .update(schema.authHandoffs)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(schema.authHandoffs.codeHash, sha256(code)),
            isNull(schema.authHandoffs.usedAt),
            sql`${schema.authHandoffs.expiresAt} > now()`,
          ),
        )
        .returning();
      if (!h) return null;
      const [session] = await db
        .select()
        .from(schema.authSessions)
        .where(
          and(
            eq(schema.authSessions.id, h.sessionId),
            isNull(schema.authSessions.revokedAt),
            sql`${schema.authSessions.expiresAt} > now()`,
          ),
        );
      if (!session) return null;
      const token = await signSessionToken(
        sessionSecret,
        { sub: session.userId, sid: session.id },
        session.expiresAt,
      );
      return { token, expiresAt: session.expiresAt, nextPath: h.nextPath };
    },

    loadRoles,
    upsertProfile,
  };
}

export type AuthService = ReturnType<typeof createAuthService>;

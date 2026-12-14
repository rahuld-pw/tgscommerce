import { SignJWT, jwtVerify } from 'jose';

export { SESSION_COOKIE } from './session-cookie';
export const SESSION_TTL_DAYS = 30;

export interface SessionClaims {
  sub: string;
  sid: string;
}

const key = (secret: string) => new TextEncoder().encode(secret);

export async function signSessionToken(
  secret: string,
  claims: SessionClaims,
  expiresAt: Date,
): Promise<string> {
  return new SignJWT({ sid: claims.sid })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .setIssuer('gurukulam')
    .sign(key(secret));
}

/** Verifies signature and expiry only. The caller must also check the session row is live. */
export async function verifySessionToken(
  secret: string,
  token: string,
): Promise<SessionClaims | null> {
  try {
    const { payload } = await jwtVerify(token, key(secret), {
      issuer: 'gurukulam',
      algorithms: ['HS256'],
    });
    if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') return null;
    return { sub: payload.sub, sid: payload.sid };
  } catch {
    return null;
  }
}

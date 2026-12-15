import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';

/**
 * Pickup codes (SPEC §9.1, DECISIONS D-008 / D-058): 6 random digits, stored as an HMAC with the
 * server pepper plus a last-2-digit hint. A copy encrypted with a key derived from the same pepper
 * lets the customer see the code again; a database leak alone reveals neither.
 */
export const PICKUP_PURPOSE = 'pickup_code';

export function hashCode(pepper: string, purpose: string, code: string): string {
  return createHmac('sha256', pepper).update(`${purpose}:${code}`).digest('hex');
}

export function codeMatches(pepper: string, purpose: string, code: string, hash: string): boolean {
  const a = Buffer.from(hashCode(pepper, purpose, code), 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

const key = (pepper: string) => createHmac('sha256', pepper).update('code-cipher:v1').digest();

export function encryptCode(pepper: string, code: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(pepper), iv);
  const body = Buffer.concat([c.update(code, 'utf8'), c.final()]);
  return `v1.${iv.toString('base64url')}.${body.toString('base64url')}.${c.getAuthTag().toString('base64url')}`;
}

export function decryptCode(pepper: string, cipher: string): string | null {
  const [v, iv, body, tag] = cipher.split('.');
  if (v !== 'v1' || !iv || !body || !tag) return null;
  try {
    const d = createDecipheriv('aes-256-gcm', key(pepper), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** A fresh pickup code with everything the database stores about it. */
export function issuePickupCode(pepper: string) {
  const code = newCode();
  return {
    code,
    codeHash: hashCode(pepper, PICKUP_PURPOSE, code),
    hint: code.slice(-2),
    codeCipher: encryptCode(pepper, code),
  };
}

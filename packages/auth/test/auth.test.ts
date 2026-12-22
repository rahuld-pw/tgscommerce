import { afterAll, describe, expect, it } from 'vitest';
import { createDb, eq, schema } from '@gk/db';
import { testDatabaseUrl } from '@gk/db/testing';
import { AuthError, createAuthService, createFakeAuthProvider } from '../src';

const handle = createDb(testDatabaseUrl('auth'), { max: 4 });
const db = handle.db;
afterAll(() => handle.close());

const SECRET = 's'.repeat(40);
const PEPPER = 'p'.repeat(40);
const service = createAuthService({
  db,
  provider: createFakeAuthProvider({ db, pepper: PEPPER, fixedOtp: '246810' }),
  sessionSecret: SECRET,
});

let n = 0;
const phone = () => `98${String(10_000_000 + n++).padStart(8, '0')}`;

describe('phone OTP login', () => {
  it('normalises the phone, verifies the OTP and issues a live session', async () => {
    const p = phone();
    const { phone: e164 } = await service.requestOtp(p);
    expect(e164).toBe(`+91${p}`);
    const session = await service.verifyOtp(`0${p}`, '246810', { client: 'mobile', ip: '1.2.3.4' });
    expect(session.user.phone).toBe(e164);
    expect(session.user.roles).toEqual([]);
    const me = await service.getSessionUser(session.token);
    expect(me?.userId).toBe(session.user.userId);
  });

  it('logging in again with the same phone returns the same user', async () => {
    const p = phone();
    await service.requestOtp(p);
    const a = await service.verifyOtp(p, '246810');
    await service.requestOtp(p);
    const b = await service.verifyOtp(p, '246810');
    expect(b.user.userId).toBe(a.user.userId);
  });

  it('rejects a wrong OTP and a reused OTP', async () => {
    const p = phone();
    await service.requestOtp(p);
    await expect(service.verifyOtp(p, '000000')).rejects.toMatchObject({ code: 'invalid_otp' });
    await service.verifyOtp(p, '246810');
    await expect(service.verifyOtp(p, '246810')).rejects.toMatchObject({ code: 'invalid_otp' });
  });

  it('rejects invalid phone numbers', async () => {
    await expect(service.requestOtp('12345')).rejects.toBeInstanceOf(AuthError);
  });

  it('rate-limits OTP requests per phone (5 per 15 minutes)', async () => {
    const p = phone();
    for (let i = 0; i < 5; i++) await service.requestOtp(p);
    await expect(service.requestOtp(p)).rejects.toMatchObject({ code: 'rate_limited' });
  });
});

describe('sessions', () => {
  it('logout revokes the session immediately', async () => {
    const p = phone();
    await service.requestOtp(p);
    const s = await service.verifyOtp(p, '246810');
    await service.logout(s.token);
    expect(await service.getSessionUser(s.token)).toBeNull();
  });

  it('blocked users lose access immediately', async () => {
    const p = phone();
    await service.requestOtp(p);
    const s = await service.verifyOtp(p, '246810');
    await db
      .update(schema.profiles)
      .set({ isBlocked: true })
      .where(eq(schema.profiles.id, s.user.userId));
    expect(await service.getSessionUser(s.token)).toBeNull();
    await service.requestOtp(p);
    await expect(service.verifyOtp(p, '246810')).rejects.toMatchObject({ code: 'blocked' });
  });

  it('rejects tampered tokens and tokens signed with another secret', async () => {
    const p = phone();
    await service.requestOtp(p);
    const s = await service.verifyOtp(p, '246810');
    expect(await service.getSessionUser(`${s.token}x`)).toBeNull();
    const other = createAuthService({
      db,
      provider: service.provider,
      sessionSecret: 'o'.repeat(40),
    });
    expect(await other.getSessionUser(s.token)).toBeNull();
  });

  it('roles granted after login apply without logging in again', async () => {
    const p = phone();
    await service.requestOtp(p);
    const s = await service.verifyOtp(p, '246810');
    await db.insert(schema.userRoles).values({ userId: s.user.userId, role: 'central_admin' });
    const me = await service.getSessionUser(s.token);
    expect(me?.roles).toEqual([{ role: 'central_admin', locationId: null, schoolId: null }]);
  });
});

describe('staff password login', () => {
  it('accepts the right password and rejects a wrong one', async () => {
    await service.provider.createUser({
      email: 'staff.test@gurukulam.test',
      password: 'Correct-horse-1',
    });
    const s = await service.loginWithPassword('Staff.Test@gurukulam.test', 'Correct-horse-1');
    expect(s.user.email).toBe('staff.test@gurukulam.test');
    await expect(
      service.loginWithPassword('staff.test@gurukulam.test', 'wrong-password'),
    ).rejects.toMatchObject({
      code: 'invalid_credentials',
    });
    await expect(
      service.loginWithPassword('nobody@gurukulam.test', 'whatever-123'),
    ).rejects.toMatchObject({
      code: 'invalid_credentials',
    });
  });
});

describe('failure-only limits', () => {
  it('successful password logins do not consume the limit; repeated failures lock the account', async () => {
    await service.provider.createUser({
      email: 'lock.test@gurukulam.test',
      password: 'Right-password-1',
    });
    for (let i = 0; i < 12; i++)
      await service.loginWithPassword('lock.test@gurukulam.test', 'Right-password-1');
    for (let i = 0; i < 10; i++) {
      await expect(
        service.loginWithPassword('lock.test@gurukulam.test', 'wrong-password-x'),
      ).rejects.toMatchObject({ code: 'invalid_credentials' });
    }
    await expect(
      service.loginWithPassword('lock.test@gurukulam.test', 'Right-password-1'),
    ).rejects.toMatchObject({ code: 'rate_limited' });
  });
});

describe('mobile → web handoff', () => {
  const login = async () => {
    const p = phone();
    await service.requestOtp(p);
    return service.verifyOtp(p, '246810', { client: 'mobile' });
  };

  it('a code is redeemed once for a token of the same session', async () => {
    const s = await login();
    const h = await service.createHandoff(s.token, '/orders/GK-261216-00001');
    const r = await service.redeemHandoff(h.code);
    expect(r?.nextPath).toBe('/orders/GK-261216-00001');
    expect((await service.getSessionUser(r!.token))?.userId).toBe(s.user.userId);
    expect(await service.redeemHandoff(h.code)).toBeNull();
    // Logging out on the phone ends the web session too (same session row).
    await service.logout(s.token);
    expect(await service.getSessionUser(r!.token)).toBeNull();
  });

  it('only payment and order pages; needs a valid token', async () => {
    const s = await login();
    await expect(service.createHandoff(s.token, '/admin')).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(service.createHandoff(s.token, 'https://evil.example/x')).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(
      service.createHandoff('bad', '/checkout/pay/00000000-0000-4000-8000-000000000000'),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('expired codes and codes of revoked sessions do nothing', async () => {
    const s = await login();
    const a = await service.createHandoff(s.token, '/orders/GK-261216-00002');
    await db
      .update(schema.authHandoffs)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.authHandoffs.nextPath, '/orders/GK-261216-00002'));
    expect(await service.redeemHandoff(a.code)).toBeNull();
    const b = await service.createHandoff(s.token, '/orders/GK-261216-00003');
    await service.logout(s.token);
    expect(await service.redeemHandoff(b.code)).toBeNull();
    expect(await service.redeemHandoff('short')).toBeNull();
  });
});

describe('fake provider: email OTP', () => {
  it('accepts the fixed code once', async () => {
    const addr = `fake.email${Date.now()}@example.com`;
    await service.requestEmailOtp(addr);
    const s = await service.verifyEmailOtp(addr, '246810');
    expect(s.user.email).toBe(addr);
    await expect(service.verifyEmailOtp(addr, '246810')).rejects.toMatchObject({
      code: 'invalid_otp',
    });
  });
});

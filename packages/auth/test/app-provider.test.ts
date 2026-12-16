import { afterAll, describe, expect, it } from 'vitest';
import { createDb, eq, schema } from '@gk/db';
import { testDatabaseUrl } from '@gk/db/testing';
import { createAppAuthProvider, createAuthService, type OtpDelivery } from '../src';

const handle = createDb(testDatabaseUrl('auth'), { max: 4 });
const db = handle.db;
afterAll(() => handle.close());

const PEPPER = 'p'.repeat(40);
const sent: { channel: string; to: string; code: string }[] = [];
let failDelivery = false;
const deliver: OtpDelivery = async (m) => {
  if (failDelivery) throw new Error('SMTP down');
  sent.push(m);
};
const service = createAuthService({
  db,
  provider: createAppAuthProvider({ db, pepper: PEPPER, deliver }),
  sessionSecret: 's'.repeat(40),
});

let n = 0;
const email = () => `App.User${n++}@Example.com`;
const lastCode = () => sent.at(-1)!.code;

describe('app provider: email OTP', () => {
  it('sends a 6-digit code to the lowercased address and signs in with it', async () => {
    const raw = email();
    const { email: addr } = await service.requestEmailOtp(raw);
    expect(addr).toBe(raw.toLowerCase());
    expect(sent.at(-1)).toMatchObject({ channel: 'email', to: addr });
    expect(lastCode()).toMatch(/^\d{6}$/);
    const s = await service.verifyEmailOtp(raw, lastCode(), { client: 'web' });
    expect(s.user.email).toBe(addr);
    expect((await service.getSessionUser(s.token))?.userId).toBe(s.user.userId);
  });

  it('stores only a hash, and a code works once', async () => {
    const addr = email().toLowerCase();
    await service.requestEmailOtp(addr);
    const code = lastCode();
    const row = await db.query.loginOtps.findFirst({
      where: eq(schema.loginOtps.identifier, `email:${addr}`),
    });
    expect(row?.codeHash).not.toContain(code);
    await service.verifyEmailOtp(addr, code);
    await expect(service.verifyEmailOtp(addr, code)).rejects.toMatchObject({
      code: 'invalid_otp',
    });
  });

  it('a new request replaces the old code; five wrong tries burn the code', async () => {
    const addr = email().toLowerCase();
    await service.requestEmailOtp(addr);
    const old = lastCode();
    await service.requestEmailOtp(addr);
    const fresh = lastCode();
    if (old !== fresh)
      await expect(service.verifyEmailOtp(addr, old)).rejects.toMatchObject({
        code: 'invalid_otp',
      });
    const wrong = fresh === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++)
      await expect(service.verifyEmailOtp(addr, wrong)).rejects.toMatchObject({
        code: 'invalid_otp',
      });
    await expect(service.verifyEmailOtp(addr, fresh)).rejects.toMatchObject({
      code: 'invalid_otp',
    });
  });

  it('an existing staff account (same email) gets its roles on email login', async () => {
    const addr = email().toLowerCase();
    const staff = await service.provider.createUser({ email: addr, password: 'Staff-pass-1234' });
    await db.insert(schema.userRoles).values({ userId: staff.userId, role: 'central_admin' });
    await service.requestEmailOtp(addr);
    const s = await service.verifyEmailOtp(addr, lastCode());
    expect(s.user.userId).toBe(staff.userId);
    expect(s.user.roles.map((r) => r.role)).toEqual(['central_admin']);
  });

  it('rejects bad addresses and reports a delivery failure as provider_error', async () => {
    await expect(service.requestEmailOtp('not-an-email')).rejects.toMatchObject({
      code: 'invalid_email',
    });
    failDelivery = true;
    try {
      await expect(service.requestEmailOtp(email())).rejects.toMatchObject({
        code: 'provider_error',
      });
    } finally {
      failDelivery = false;
    }
  });
});

describe('app provider: staff passwords and phone codes', () => {
  it('password login uses user_credentials', async () => {
    const addr = email().toLowerCase();
    await service.provider.createUser({ email: addr, password: 'Right-password-1' });
    const s = await service.loginWithPassword(addr, 'Right-password-1');
    expect(s.user.email).toBe(addr);
    await expect(service.loginWithPassword(addr, 'Wrong-password-1')).rejects.toMatchObject({
      code: 'invalid_credentials',
    });
  });

  it('phone codes go out over SMS', async () => {
    const p = `97${String(10_000_000 + n++).padStart(8, '0')}`;
    await service.requestOtp(p);
    expect(sent.at(-1)).toMatchObject({ channel: 'sms', to: `+91${p}` });
    const s = await service.verifyOtp(p, lastCode());
    expect(s.user.phone).toBe(`+91${p}`);
  });
});

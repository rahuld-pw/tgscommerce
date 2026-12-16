import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, schema, sql } from '@gk/db';
import {
  type AdminContext,
  integrationEnv,
  listIntegrations,
  openSettings,
  saveIntegration,
  sealSettings,
} from '../src';
import { actor, db, handle } from './helpers';

const BASE = { CODE_PEPPER: 'test-pepper-0123456789abcdef0123456789', SHIPPING_PROVIDERS: 'fake' };
let superAdmin: AdminContext;
let central: AdminContext;

beforeAll(async () => {
  superAdmin = await actor('admin@gurukulam.test');
  central = await actor('catalog@gurukulam.test');
  await db.delete(schema.integrationSettings);
});
afterAll(async () => {
  await db.delete(schema.integrationSettings);
  await handle.close();
});

const GMAIL = {
  SMTP_HOST: 'smtp.gmail.com',
  SMTP_PORT: '465',
  SMTP_USER: 'store.test@gmail.com',
  SMTP_PASSWORD: 'abcd efgh ijkl mnop',
};

describe('sealed settings', () => {
  it('round-trips, and a box cannot be opened under another id or key', () => {
    const box = sealSettings(BASE, 'smtp', { A: '1' });
    expect(box).not.toContain('"A"');
    expect(openSettings(BASE, 'smtp', box)).toEqual({ A: '1' });
    expect(openSettings(BASE, 'razorpay', box)).toBeNull();
    expect(openSettings({ CODE_PEPPER: 'x'.repeat(40) }, 'smtp', box)).toBeNull();
    const own = { ...BASE, SETTINGS_ENCRYPTION_KEY: 'k'.repeat(40) };
    expect(openSettings(own, 'smtp', sealSettings(own, 'smtp', { A: '1' }))).toEqual({ A: '1' });
  });
});

describe('admin integrations', () => {
  it('only super admins may list or change them', async () => {
    await expect(listIntegrations(central, BASE)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      saveIntegration(central, BASE, 'smtp', { enabled: true, values: GMAIL }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('refuses to enable with required fields missing', async () => {
    await expect(
      saveIntegration(superAdmin, BASE, 'razorpay', {
        enabled: true,
        values: { RAZORPAY_KEY_ID: 'rzp_test_1' },
      }),
    ).rejects.toMatchObject({ code: 'invalid' });
  });

  it('Gmail SMTP: saved encrypted, laid over env, secret hidden in the list and the audit', async () => {
    await saveIntegration(superAdmin, BASE, 'smtp', { enabled: true, values: GMAIL });
    const [row] = await db
      .select()
      .from(schema.integrationSettings)
      .where(eq(schema.integrationSettings.id, 'smtp'));
    expect(row!.secretBox).not.toContain('abcd');

    const { env } = await integrationEnv(db, BASE);
    expect(env.NOTIFY_EMAIL).toBe('smtp');
    expect(env.SMTP_URL).toBe('smtps://store.test%40gmail.com:abcdefghijklmnop@smtp.gmail.com:465');
    expect(env.EMAIL_FROM).toBe('Gurukulam Store <store.test@gmail.com>');

    const view = (await listIntegrations(superAdmin, BASE)).find((i) => i.id === 'smtp')!;
    const pw = view.fields.find((x) => x.key === 'SMTP_PASSWORD')!;
    expect(pw).toMatchObject({ secret: true, saved: true, value: null });
    expect(view.fields.find((x) => x.key === 'SMTP_USER')!.value).toBe('store.test@gmail.com');

    const [audit] = (await db.execute(
      sql`select after::text as after from audit_logs where action = 'integration.updated' and entity_id = 'smtp' order by id desc limit 1`,
    )) as unknown as { after: string }[];
    expect(audit!.after).toContain('SMTP_PASSWORD');
    expect(audit!.after).not.toContain('abcd');
  });

  it('a blank secret keeps the saved one; disabling removes the overlay', async () => {
    await saveIntegration(superAdmin, BASE, 'smtp', {
      enabled: true,
      values: { ...GMAIL, SMTP_PASSWORD: '', EMAIL_FROM: 'Shop <store.test@gmail.com>' },
    });
    let { env } = await integrationEnv(db, BASE);
    expect(env.SMTP_URL).toContain('abcdefghijklmnop');
    expect(env.EMAIL_FROM).toBe('Shop <store.test@gmail.com>');
    await saveIntegration(superAdmin, BASE, 'smtp', { enabled: false, values: GMAIL });
    ({ env } = await integrationEnv(db, BASE));
    expect(env.NOTIFY_EMAIL).toBeUndefined();
  });

  it('couriers replace the fake courier; payments switch to Razorpay', async () => {
    await saveIntegration(superAdmin, BASE, 'delhivery', {
      enabled: true,
      values: { DELHIVERY_API_TOKEN: 't1', DELHIVERY_WEBHOOK_TOKEN: 'w1' },
    });
    await saveIntegration(superAdmin, BASE, 'razorpay', {
      enabled: true,
      values: {
        RAZORPAY_KEY_ID: 'rzp_test_1',
        RAZORPAY_KEY_SECRET: 's1',
        RAZORPAY_WEBHOOK_SECRET: 'w1',
      },
    });
    const { env, version } = await integrationEnv(db, BASE);
    expect(env.SHIPPING_PROVIDERS).toBe('delhivery');
    expect(env.PAYMENTS_PROVIDER).toBe('razorpay');
    expect(version).toContain('razorpay:1');
  });
});

'use server';

import { randomUUID } from 'node:crypto';
import { assertCan, INTEGRATIONS, invalid, saveIntegration } from '@gk/core';
import { format, t } from '@/lib/i18n';
import { type FormState, runAdmin } from '@/server/admin-action';
import { env } from '@/server/env';
import { payments, providers } from '@/server/services';
import { PaymentProviderError, razorpayMode } from '@gk/payments';

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;
const PATHS = ['/admin/integrations'];

export const saveIntegrationAction: Action = async (_p, fd) =>
  runAdmin(async (ctx) => {
    const id = String(fd.get('id') ?? '');
    const def = INTEGRATIONS.find((d) => d.id === id);
    const values: Record<string, string> = {};
    for (const f of def?.fields ?? []) values[f.key] = String(fd.get(f.key) ?? '');
    // Same checks as the core service, with messages a person can act on (D-152).
    const bad = def?.check?.(
      Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim())),
    );
    if (bad?.length)
      throw invalid(
        bad
          .map((k) => t.integrations.badField[k as keyof typeof t.integrations.badField] ?? k)
          .join(' '),
      );
    await saveIntegration(ctx, env(), id, { enabled: fd.get('enabled') === 'on', values });
    return t.integrations.saved;
  }, PATHS);

/** Send one email through the current email settings to the signed-in super admin. */
export const testEmailAction: Action = async () =>
  runAdmin(async (ctx) => {
    assertCan(ctx.actor, 'integrations.manage');
    const me = await ctx.db.query.profiles.findFirst({
      where: (p, { eq }) => eq(p.id, ctx.actor.userId),
    });
    if (!me?.email) throw invalid(t.integrations.noEmailOnAccount);
    const sender = (await providers()).notifier.sender('email');
    if (!sender || sender.provider === 'fake') throw invalid(t.integrations.emailOff);
    const r = await sender.send({
      id: randomUUID(),
      channel: 'email',
      to: me.email,
      subject: t.integrations.testSubject,
      body: t.integrations.testBody,
      vars: [],
    });
    if (!r.ok) throw invalid(format(t.integrations.testFailed, { error: r.error }));
    return format(t.integrations.testSent, { email: me.email });
  }, PATHS);

/** One authenticated call to Razorpay with the saved keys, so a typo shows up before checkout. */
export const testRazorpayAction: Action = async () =>
  runAdmin(async (ctx) => {
    assertCan(ctx.actor, 'integrations.manage');
    const p = await payments();
    if (p.name !== 'razorpay' || !p.checkKeys) throw invalid(t.integrations.razorpayOff);
    try {
      await p.checkKeys();
    } catch (e) {
      throw invalid(
        format(t.integrations.razorpayFailed, {
          error: e instanceof PaymentProviderError ? e.message : 'unknown error',
        }),
      );
    }
    const mode = razorpayMode(p.publicKey);
    return mode === 'live' ? t.integrations.razorpayOkLive : t.integrations.razorpayOkTest;
  }, PATHS);

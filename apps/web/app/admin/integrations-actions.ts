'use server';

import { randomUUID } from 'node:crypto';
import { assertCan, INTEGRATIONS, invalid, saveIntegration } from '@gk/core';
import { format, t } from '@/lib/i18n';
import { type FormState, runAdmin } from '@/server/admin-action';
import { env } from '@/server/env';
import { providers } from '@/server/services';

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;
const PATHS = ['/admin/integrations'];

export const saveIntegrationAction: Action = async (_p, fd) =>
  runAdmin(async (ctx) => {
    const id = String(fd.get('id') ?? '');
    const def = INTEGRATIONS.find((d) => d.id === id);
    const values: Record<string, string> = {};
    for (const f of def?.fields ?? []) values[f.key] = String(fd.get(f.key) ?? '');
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

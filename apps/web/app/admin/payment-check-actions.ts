'use server';

import { assertCan, runPaymentCheck } from '@gk/core';
import { t } from '@/lib/i18n';
import { type FormState, runAdmin, str } from '@/server/admin-action';
import { db } from '@/server/db';
import { payments } from '@/server/services';

/** "Run now" on Admin → Payment check (D-161). */
export async function runPaymentCheckAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      assertCan(ctx.actor, 'payments.check');
      const date = str(fd, 'date');
      const r = await runPaymentCheck(db(), {
        provider: await payments(),
        ...(date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? { date } : {}),
        triggeredBy: ctx.actor.userId,
      });
      return t.paymentCheck.started.replace('{status}', t.paymentCheck.statuses[r.status]);
    },
    ['/admin/payment-check'],
  );
}

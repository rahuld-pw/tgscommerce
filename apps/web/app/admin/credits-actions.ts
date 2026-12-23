'use server';

import { redirect } from 'next/navigation';
import type { Route } from 'next';
import { DomainError, issueCredit, type CreditKind, voidCredit } from '@gk/core';
import { schema, sql } from '@gk/db';
import { t } from '@/lib/i18n';
import { type FormState, paise, runAdmin, str } from '@/server/admin-action';
import { db } from '@/server/db';
import { env } from '@/server/env';

/** Issue a gift card or credit note, then open its page, which shows the code (D-158). */
export async function issueCreditAction(_: FormState, fd: FormData): Promise<FormState> {
  let id: string | null = null;
  const res = await runAdmin(
    async (ctx) => {
      const who = str(fd, 'customer')?.trim() ?? '';
      let userId: string | null = null;
      if (who) {
        const phone = who.replace(/[\s-]/g, '');
        const [p] = await db()
          .select({ id: schema.profiles.id })
          .from(schema.profiles)
          .where(
            sql`${schema.profiles.phone} = ${/^\d{10}$/.test(phone) ? `+91${phone}` : phone}
                or ${schema.profiles.email} = ${who}`,
          )
          .limit(1);
        if (!p) throw new DomainError('invalid', t.credits.customerMissing, 422);
        userId = p.id;
      }
      const expires = str(fd, 'expiresAt');
      const kind = (str(fd, 'kind') === 'credit_note' ? 'credit_note' : 'gift_card') as CreditKind;
      const r = await issueCredit(ctx, env().CODE_PEPPER, {
        kind,
        amountPaise: paise(fd, 'amount') ?? 0,
        userId,
        schoolId: str(fd, 'schoolId') || null,
        expiresAt: expires ? new Date(`${expires}T23:59:59+05:30`) : null,
        note: str(fd, 'note') ?? null,
      });
      id = r.id;
    },
    ['/admin/credits'],
  );
  if (res?.ok && id) redirect(`/admin/credits/${id}?new=1` as Route);
  return res;
}

export async function voidCreditAction(id: string, _: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      await voidCredit(ctx, id, str(fd, 'reason') ?? '');
      return t.credits.voided;
    },
    ['/admin/credits', `/admin/credits/${id}`],
  );
}

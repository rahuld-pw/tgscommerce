'use server';

import { closeTill, reviewTillClose } from '@gk/core';
import { format, t } from '@/lib/i18n';
import { type FormState, paise, runAdmin, runStore, str } from '@/server/admin-action';

/** Close (or, for a manager, recount) the till for a day (D-162). */
export const closeTillAction = async (
  locationId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> =>
  runStore(
    async (ctx) => {
      const r = await closeTill(ctx, {
        locationId,
        date: str(fd, 'date') || undefined,
        countedCashPaise: paise(fd, 'countedCash') ?? -1,
        countedUpiPaise: paise(fd, 'countedUpi') ?? -1,
        note: str(fd, 'note') ?? null,
      });
      return format(t.till.closed, { status: t.till.statuses[r.status] });
    },
    [`/store/${locationId}/till`, '/admin/tills', '/admin'],
  );

/** An admin marks a short or over day as looked into. */
export const reviewTillAction = async (
  id: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> =>
  runAdmin(
    async (ctx) => {
      await reviewTillClose(ctx, id, { note: str(fd, 'reviewNote') ?? null });
    },
    ['/admin/tills', '/admin'],
  );

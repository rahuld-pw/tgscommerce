'use server';

import { saveFunSettings } from '@gk/core';
import { parsePrizeLines } from '@gk/validators';
import { t } from '@/lib/i18n';
import { bool, type FormState, runAdmin, str } from '@/server/admin-action';

const rupees = (fd: FormData, key: string) => Math.round(Number(str(fd, key) ?? '0') * 100);

/** Deal of the day, scratch cards and the wheel (D-187). */
export async function saveFunSettingsAction(_: FormState, fd: FormData): Promise<FormState> {
  const A = t.discover.admin;
  const prizes = parsePrizeLines(str(fd, 'prizes') ?? '');
  if (!prizes) return { ok: false, message: A.invalidPrizes, at: Date.now() };
  return runAdmin(
    async (ctx) => {
      await saveFunSettings(ctx, {
        dealProductId: str(fd, 'dealProductId') || null,
        scratchEnabled: bool(fd, 'scratchEnabled'),
        spinEnabled: bool(fd, 'spinEnabled'),
        prizes,
        minOrderPaise: rupees(fd, 'minOrder'),
        validDays: Number(str(fd, 'validDays') ?? '30'),
        percentCapPaise: rupees(fd, 'percentCap'),
      });
      return A.saved;
    },
    ['/', '/admin/deals'],
  );
}

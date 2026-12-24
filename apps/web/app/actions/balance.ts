'use server';

import { acceptBalanceSuggestion, BALANCE_DEFAULTS } from '@gk/core';
import { format, t } from '@/lib/i18n';
import { type FormState, int, runAdmin, runStore, str } from '@/server/admin-action';

/** Accept a balancing suggestion as a transfer (D-175); quantities are re-checked on the server. */
export async function acceptBalanceAction(
  panel: 'admin' | 'store',
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  const run = panel === 'admin' ? runAdmin : runStore;
  return run(
    async (ctx) => {
      const lines: { skuId: string; quantity: number }[] = [];
      for (const [k, v] of fd.entries()) {
        if (!k.startsWith('qty:')) continue;
        const quantity = Number(v);
        if (Number.isFinite(quantity) && quantity > 0) lines.push({ skuId: k.slice(4), quantity });
      }
      const r = await acceptBalanceSuggestion(ctx, {
        fromLocationId: str(fd, 'from') ?? '',
        toLocationId: str(fd, 'to') ?? '',
        lines,
        options: {
          lookbackDays: int(fd, 'lookback') ?? BALANCE_DEFAULTS.lookbackDays,
          targetDays: int(fd, 'target') ?? BALANCE_DEFAULTS.targetDays,
        },
      });
      return format(t.balance.created, { no: r.transferNo });
    },
    ['/admin/transfers', '/store'],
  );
}

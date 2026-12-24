import { balanceSuggestions, canAtLocation } from '@gk/core';
import { Card } from '@gk/ui';
import {
  BalanceList,
  BalanceOptionsForm,
  balanceOptions,
} from '@/components/inventory/balance-list';
import { t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

/** Balancing moves into or out of this store, for its manager (D-175). */
export default async function StoreBalancePage({
  params,
  searchParams,
}: PageProps<'/store/[loc]/balance'>) {
  const { loc } = await params;
  const opts = balanceOptions(await searchParams);
  const { ctx } = await pageStore();
  if (!canAtLocation(ctx.actor, loc, 'manager'))
    return (
      <Card>
        <p className="text-sm text-ink-500">{t.balance.managersOnly}</p>
      </Card>
    );
  const suggestions = await balanceSuggestions(ctx, { ...opts, locationId: loc });
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">{t.balance.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{t.balance.storeIntro}</p>
      </div>
      <BalanceOptionsForm {...opts} />
      <BalanceList panel="store" suggestions={suggestions} {...opts} />
    </div>
  );
}

import { balanceSuggestions } from '@gk/core';
import {
  BalanceList,
  BalanceOptionsForm,
  balanceOptions,
} from '@/components/inventory/balance-list';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

/** Stock balancing across every city (D-175). */
export default async function AdminBalancePage({
  searchParams,
}: PageProps<'/admin/transfers/balance'>) {
  const opts = balanceOptions(await searchParams);
  const { ctx } = await pageAdmin();
  const suggestions = await balanceSuggestions(ctx, opts);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">{t.balance.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{t.balance.intro}</p>
      </div>
      <BalanceOptionsForm {...opts} />
      <BalanceList panel="admin" suggestions={suggestions} {...opts} />
    </div>
  );
}

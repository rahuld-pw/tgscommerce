import type { Child } from '@gk/core';
import { reorderAction } from '@/app/actions/growth';
import { InlineForm } from '@/components/account/inline-form';
import { ReturnIcon } from '@/components/icons';
import { t } from '@/lib/i18n';

const R = t.growth.reorder;

/**
 * "Buy it again" (D-154): the order's items back in the cart at today's prices. With children on
 * the account, the shopper picks whose name goes on name labels (a younger sibling, say).
 */
export function ReorderCard({ orderNo, kids }: { orderNo: string; kids: Child[] }) {
  return (
    <section
      className="space-y-3 rounded-3xl bg-white p-5 text-sm shadow-card ring-1 ring-ink-300/60"
      data-testid="reorder"
    >
      <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-ink-900">
        <ReturnIcon className="size-5 text-brand-600" />
        {R.title}
      </h2>
      <p className="text-ink-700">{R.intro}</p>
      <InlineForm action={reorderAction.bind(null, orderNo)} submitLabel={R.button}>
        {kids.length > 0 && (
          <label className="block">
            <span className="mb-1 block font-medium">{R.forWhom}</span>
            <select
              name="childName"
              defaultValue=""
              className="h-10 w-full rounded-xl border border-ink-300/80 bg-white px-3"
            >
              <option value="">{R.sameName}</option>
              {kids.map((k) => (
                <option key={k.id} value={k.name}>
                  {k.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </InlineForm>
    </section>
  );
}

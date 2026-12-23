import type { ExchangePlan, ExchangeView } from '@gk/core';
import { Badge, Card } from '@gk/ui';
import { cancelMyExchangeAction, requestExchangeAction } from '@/app/actions/exchanges';
import { AdminForm } from '@/components/admin/admin-form';
import { formatInr, shortDate } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

const X = t.exchanges;
const select = 'w-full rounded-xl border border-ink-300 bg-white px-3 py-2 text-sm';

/** What the difference means for the parent: pay at the store, a credit note, or nothing. */
export function differenceText(paise: number): string {
  if (paise > 0) return format(X.pay, { amount: formatInr(paise) });
  if (paise < 0) return format(X.credit, { amount: formatInr(-paise) });
  return X.same;
}

/** A small labelled select with an id unique to its form. */
export function PickField({
  id,
  name,
  label,
  options,
}: {
  id: string;
  name: string;
  label: string;
  options: { value: string; label: string; disabled?: boolean }[];
}) {
  return (
    <label htmlFor={id} className="block space-y-1 text-sm">
      <span className="font-medium text-ink-700">{label}</span>
      <select id={id} name={name} className={select} required>
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function ExchangeRow({ x, orderNo }: { x: ExchangeView; orderNo: string }) {
  return (
    <li className="space-y-1 border-t border-ink-100 pt-2" data-testid="exchange-row">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">
          {x.productName}: {format(X.swap, { from: x.fromLabel, to: x.toLabel, qty: x.quantity })}
        </p>
        <Badge
          tone={
            x.status === 'completed' ? 'success' : x.status === 'requested' ? 'info' : 'neutral'
          }
        >
          {X.statuses[x.status]}
        </Badge>
      </div>
      <p className="text-ink-700">
        {x.exchangeNo} · {x.storeName}
        {x.status === 'requested' && x.holdUntil
          ? ` · ${format(X.holdUntil, { date: shortDate(x.holdUntil.slice(0, 10)) })}`
          : ''}
      </p>
      {x.status === 'requested' && x.differencePaise > 0 && (
        <p className="font-medium">
          {format(X.payAtStore, { amount: formatInr(x.differencePaise) })}
        </p>
      )}
      {x.creditCode && (
        <p
          className="rounded-xl bg-green-50 px-3 py-2 text-emerald-700"
          data-testid="exchange-credit"
        >
          {format(X.creditNote, { amount: formatInr(-x.differencePaise), code: x.creditCode })}{' '}
          {X.creditNoteHint}
        </p>
      )}
      {x.status === 'requested' && (
        <AdminForm
          action={cancelMyExchangeAction.bind(null, orderNo, x.id)}
          variant="danger"
          submitLabel={X.cancel}
        />
      )}
    </li>
  );
}

/** Customer order page: swap a delivered uniform for another size at a store (D-167). */
export function ExchangeCard({ plan, orderNo }: { plan: ExchangePlan; orderNo: string }) {
  if (!plan.items.length && !plan.exchanges.length) return null;
  const until = plan.items.reduce<string | null>((a, i) => (!a || i.until < a ? i.until : a), null);
  return (
    <Card className="space-y-3 rounded-3xl" data-testid="exchange-card">
      <h2 className="font-display text-lg font-extrabold">{X.title}</h2>
      {plan.items.length > 0 && plan.stores.length > 0 && (
        <>
          {until && (
            <p className="text-sm text-ink-500">
              {format(X.hint, { date: shortDate(until.slice(0, 10)) })}
            </p>
          )}
          {plan.items.map((item) => (
            <AdminForm
              key={item.orderItemId}
              action={requestExchangeAction.bind(null, orderNo)}
              submitLabel={X.submit}
              className="space-y-2 border-t border-ink-100 pt-3"
              resetOnSuccess
            >
              <input type="hidden" name="orderItemId" value={item.orderItemId} />
              <p className="text-sm font-medium">
                {item.productName} · {item.fromLabel}
              </p>
              <div className="grid gap-2 sm:grid-cols-3">
                <PickField
                  id={`x-size-${item.orderItemId}`}
                  name="toSkuId"
                  label={X.size}
                  options={item.sizes.map((s) => {
                    const stock = Object.values(s.free).reduce((a, b) => a + b, 0);
                    return {
                      value: s.skuId,
                      label: `${s.label} · ${differenceText(s.diffPerUnitPaise)}${stock ? '' : ` · ${X.outOfStock}`}`,
                      disabled: !stock,
                    };
                  })}
                />
                <PickField
                  id={`x-store-${item.orderItemId}`}
                  name="locationId"
                  label={X.store}
                  options={plan.stores.map((s) => ({ value: s.id, label: s.name }))}
                />
                <PickField
                  id={`x-qty-${item.orderItemId}`}
                  name="quantity"
                  label={X.qty}
                  options={Array.from({ length: item.maxQty }, (_, i) => ({
                    value: String(i + 1),
                    label: String(i + 1),
                  }))}
                />
              </div>
              <label className="block space-y-1 text-sm" htmlFor={`x-note-${item.orderItemId}`}>
                <span className="font-medium text-ink-700">{X.reason}</span>
                <input
                  id={`x-note-${item.orderItemId}`}
                  name="reason"
                  maxLength={200}
                  className={select}
                />
              </label>
            </AdminForm>
          ))}
        </>
      )}
      {plan.exchanges.length > 0 && (
        <section className="space-y-2 text-sm">
          <h3 className="font-semibold">{X.yours}</h3>
          <ul className="space-y-2">
            {plan.exchanges.map((x) => (
              <ExchangeRow key={x.id} x={x} orderNo={orderNo} />
            ))}
          </ul>
        </section>
      )}
    </Card>
  );
}

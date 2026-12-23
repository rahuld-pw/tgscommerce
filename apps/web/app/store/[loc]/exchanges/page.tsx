import { deskExchangeOptions, type ExchangeView, storeExchanges } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import {
  cancelStoreExchangeAction,
  completeExchangeAction,
  deskExchangeAction,
} from '@/app/actions/exchanges';
import { AdminForm } from '@/components/admin/admin-form';
import { differenceText, PickField } from '@/components/fulfilment/exchange-card';
import { formatInr, shortDate } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { orNotFound, pageStore } from '@/server/admin-page';

const X = t.exchanges;
const input = 'w-full rounded-xl border border-ink-300 bg-white px-3 py-2 text-sm';

/** Condition of the returned item and, for a dearer size, how the difference was paid. */
function SettleFields({ id, differencePaise }: { id: string; differencePaise: number }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <PickField
        id={`c-${id}`}
        name="condition"
        label={X.condition}
        options={(['resellable', 'damaged'] as const).map((c) => ({
          value: c,
          label: X.conditions[c],
        }))}
      />
      {differencePaise > 0 && (
        <>
          <PickField
            id={`m-${id}`}
            name="method"
            label={X.method}
            options={(['cash', 'upi'] as const).map((m) => ({ value: m, label: X.methods[m] }))}
          />
          <label htmlFor={`r-${id}`} className="block space-y-1 text-sm">
            <span className="font-medium text-ink-700">{X.reference}</span>
            <input id={`r-${id}`} name="reference" maxLength={60} className={input} />
          </label>
        </>
      )}
    </div>
  );
}

function money(paise: number) {
  if (paise > 0) return format(X.collect, { amount: formatInr(paise) });
  if (paise < 0) return format(X.willCredit, { amount: formatInr(-paise) });
  return X.noDifference;
}

function Row({ x, loc }: { x: ExchangeView; loc: string }) {
  return (
    <li className="space-y-2 border-t border-ink-100 pt-3 text-sm" data-testid="desk-exchange">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">
          {x.exchangeNo} · {x.productName}:{' '}
          {format(X.swap, { from: x.fromLabel, to: x.toLabel, qty: x.quantity })}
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
        {X.customer}: {x.customerName ?? '—'} · <strong>{money(x.differencePaise)}</strong>
        {x.status === 'requested' && x.holdUntil
          ? ` · ${format(X.holdUntil, { date: shortDate(x.holdUntil.slice(0, 10)) })}`
          : ''}
      </p>
      {x.status === 'requested' && (
        <div className="space-y-2">
          <AdminForm
            action={completeExchangeAction.bind(null, loc, x.id)}
            submitLabel={X.complete}
            className="space-y-2"
          >
            <SettleFields id={x.id} differencePaise={x.differencePaise} />
          </AdminForm>
          <AdminForm
            action={cancelStoreExchangeAction.bind(null, loc, x.id)}
            submitLabel={X.cancelHold}
            variant="secondary"
          />
        </div>
      )}
    </li>
  );
}

/** Store desk: held size exchanges, walk-ins, and the last week's exchanges (D-167). */
export default async function StoreExchangesPage({
  params,
  searchParams,
}: PageProps<'/store/[loc]/exchanges'>) {
  const { loc } = await params;
  const sp = await searchParams;
  const { ctx } = await pageStore();
  const list = await orNotFound(storeExchanges(ctx, loc));
  const orderNo = typeof sp.order === 'string' ? sp.order.trim().toUpperCase() : '';
  const walkIn = orderNo ? await deskExchangeOptions(ctx, loc, orderNo) : null;
  return (
    <div className="space-y-6" data-testid="store-exchanges">
      <div>
        <h1 className="text-2xl font-semibold">{X.storeTitle}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{X.storeHint}</p>
      </div>

      <Card>
        <CardTitle className="mb-3">{X.open}</CardTitle>
        {list.open.length ? (
          <ul className="space-y-3">
            {list.open.map((x) => (
              <Row key={x.id} x={x} loc={loc} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-500">{X.none}</p>
        )}
      </Card>

      <Card className="space-y-3" data-testid="walk-in-exchange">
        <CardTitle>{X.walkIn}</CardTitle>
        <p className="text-sm text-ink-500">{X.walkInHint}</p>
        <form method="get" className="flex flex-wrap items-end gap-2">
          <label htmlFor="x-order" className="space-y-1 text-sm">
            <span className="block font-medium text-ink-700">{X.orderNo}</span>
            <input id="x-order" name="order" defaultValue={orderNo} className={input} required />
          </label>
          <button
            type="submit"
            className="rounded-xl bg-ink-900 px-4 py-2 text-sm font-semibold text-white"
          >
            {X.find}
          </button>
        </form>
        {orderNo && !walkIn && <p className="text-sm text-rose-700">{X.notFound}</p>}
        {walkIn && !walkIn.items.length && <p className="text-sm text-ink-500">{X.nothing}</p>}
        {walkIn?.items.map((item) => (
          <AdminForm
            key={item.orderItemId}
            action={deskExchangeAction.bind(null, loc, orderNo)}
            submitLabel={X.complete}
            className="space-y-2 border-t border-ink-100 pt-3"
          >
            <input type="hidden" name="orderItemId" value={item.orderItemId} />
            <p className="text-sm font-medium">
              {item.productName} · {item.fromLabel}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <PickField
                id={`w-size-${item.orderItemId}`}
                name="toSkuId"
                label={X.size}
                options={item.sizes.map((s) => {
                  const free = s.free[loc] ?? 0;
                  return {
                    value: s.skuId,
                    label: `${s.label} · ${differenceText(s.diffPerUnitPaise)} · ${
                      free ? format(X.inStock, { n: free }) : X.outOfStock
                    }`,
                    disabled: !free,
                  };
                })}
              />
              <PickField
                id={`w-qty-${item.orderItemId}`}
                name="quantity"
                label={X.qty}
                options={Array.from({ length: item.maxQty }, (_, i) => ({
                  value: String(i + 1),
                  label: String(i + 1),
                }))}
              />
            </div>
            {/* The difference depends on the size chosen, so payment fields are always shown. */}
            <SettleFields id={`w-${item.orderItemId}`} differencePaise={1} />
          </AdminForm>
        ))}
      </Card>

      {list.done.length > 0 && (
        <Card>
          <CardTitle className="mb-3">{X.done}</CardTitle>
          <ul className="space-y-3">
            {list.done.map((x) => (
              <Row key={x.id} x={x} loc={loc} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

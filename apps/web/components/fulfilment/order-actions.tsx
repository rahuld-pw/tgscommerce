import type { OrderDetail } from '@gk/core';
import { Badge, Card } from '@gk/ui';
import { cancelOrderAction, requestReturnAction } from '@/app/actions/fulfilment';
import { AdminForm } from '@/components/admin/admin-form';
import { Field } from '@/components/admin/fields';
import { formatInr, shortDate } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';

type Reason = keyof typeof t.orders.returnReasons;

/** Cancel button, return request form, returns and refunds on the customer's order page. */
export function OrderActions({ order }: { order: OrderDetail }) {
  const items = new Map(order.items.map((i) => [i.id, i]));
  const until = order.returnable.reduce<string | null>(
    (a, r) => (!a || r.until < a ? r.until : a),
    null,
  );
  return (
    <>
      {order.canCancel && (
        <Card className="space-y-2 rounded-3xl" data-testid="cancel-order">
          <h2 className="font-display text-lg font-extrabold">{t.orders.cancel}</h2>
          <AdminForm
            action={cancelOrderAction}
            variant="danger"
            submitLabel={t.orders.cancelConfirm}
          >
            <input type="hidden" name="orderNo" value={order.orderNo} />
            <Field name="reason" id="cancel-reason" label={t.orders.cancelReason} required />
          </AdminForm>
        </Card>
      )}

      {order.returnable.length > 0 && (
        <Card className="space-y-2 rounded-3xl" data-testid="return-form">
          <h2 className="font-display text-lg font-extrabold">{t.orders.returnTitle}</h2>
          {until && (
            <p className="text-sm text-ink-500">
              {format(t.orders.returnHint, { date: shortDate(until.slice(0, 10)) })}
            </p>
          )}
          <AdminForm
            action={requestReturnAction}
            submitLabel={t.orders.returnSubmit}
            className="space-y-3"
          >
            <input type="hidden" name="orderNo" value={order.orderNo} />
            {order.returnable.map((r) => {
              const it = items.get(r.orderItemId);
              return (
                <fieldset
                  key={r.orderItemId}
                  className="space-y-1 border-t border-ink-100 pt-2 text-sm"
                >
                  <input type="hidden" name="orderItemId" value={r.orderItemId} />
                  <legend className="font-medium">{it?.productName ?? ''}</legend>
                  <div className="flex flex-wrap gap-3">
                    <label className="flex items-center gap-2">
                      {t.orders.returnQty}
                      <select
                        name={`qty.${r.orderItemId}`}
                        defaultValue="0"
                        className="rounded border border-ink-300 px-2 py-1"
                      >
                        {Array.from({ length: r.max + 1 }, (_, n) => (
                          <option key={n} value={n}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-2">
                      {t.orders.returnReason}
                      <select
                        name={`reason.${r.orderItemId}`}
                        className="rounded border border-ink-300 px-2 py-1"
                      >
                        {r.reasons.map((x) => (
                          <option key={x} value={x}>
                            {t.orders.returnReasons[x as Reason] ?? x}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </fieldset>
              );
            })}
            <Field name="note" id="return-note" label={t.orders.returnNote} />
          </AdminForm>
        </Card>
      )}

      {order.returns.length > 0 && (
        <Card className="space-y-2 text-sm" data-testid="order-returns">
          <h2 className="font-semibold">{t.orders.returns}</h2>
          <ul className="divide-y divide-ink-100">
            {order.returns.map((r) => (
              <li key={r.id} className="py-2">
                <div className="flex justify-between gap-2">
                  <span>
                    {r.returnNo} · {t.orders.returnSources[r.source]}
                  </span>
                  <Badge>{t.orders.returnStatus[r.status]}</Badge>
                </div>
                <span className="text-ink-500">
                  {r.items
                    .map((i) => `${items.get(i.orderItemId)?.productName ?? ''} × ${i.quantity}`)
                    .join(', ')}
                  {r.refundPaise > 0 ? ` · ${formatInr(r.refundPaise)}` : ''}
                </span>
                {r.note && r.status === 'rejected' && <p className="text-ink-700">{r.note}</p>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {order.refunds.length > 0 && (
        <Card className="space-y-2 rounded-3xl text-sm" data-testid="order-refunds">
          <h2 className="font-semibold">{t.orders.refunds}</h2>
          <ul>
            {order.refunds.map((r, i) => (
              <li key={i} className="flex justify-between gap-2">
                <span>{dateTime(r.createdAt)}</span>
                <span>
                  {format(t.orders.refundLine, {
                    amount: formatInr(r.amountPaise),
                    status:
                      r.method === 'manual' && r.status !== 'processed'
                        ? t.orders.refundManual
                        : t.orders.refundStatus[r.status],
                  })}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

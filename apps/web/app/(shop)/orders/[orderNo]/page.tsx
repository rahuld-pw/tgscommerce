import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import {
  deliveryQrPayload,
  DomainError,
  getMyOrder,
  type OrderDetail,
  pickupSlots,
} from '@gk/core';
import { Badge, Card } from '@gk/ui';
import { formatInr, shortDate } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { etaRange, pickupQrPayload, placedText } from '@/lib/order-format';
import { OrderActions } from '@/components/fulfilment/order-actions';
import { PushToggle } from '@/components/pwa/push-toggle';
import { SlotPicker } from '@/components/growth/slot-picker';
import { dateTime } from '@/lib/inventory-format';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { webPushPublicKey } from '@/server/services';

export const metadata: Metadata = { title: 'Order', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function OrderPage({ params, searchParams }: PageProps<'/orders/[orderNo]'>) {
  const { orderNo } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/orders/${orderNo}`);
  let order: OrderDetail;
  try {
    order = await getMyOrder(db(), user.userId, orderNo, env().CODE_PEPPER);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'not_found') notFound();
    throw e;
  }
  const qr = new Map<string, string>();
  const svg = (payload: string) => QRCode.toString(payload, { type: 'svg', margin: 1, width: 160 });
  for (const s of order.shipmentDetails) {
    if (s.pickupCode) qr.set(s.id, await svg(pickupQrPayload(s.shipmentNo, s.pickupCode)));
    // The delivery person scans this instead of asking for the code (D-126).
    else if (s.deliveryOtp) qr.set(s.id, await svg(deliveryQrPayload(s.shipmentNo, s.deliveryOtp)));
  }
  const itemById = new Map(order.items.map((i) => [i.id, i]));
  // Pickup times (D-129), only where the store offers them.
  const slots = new Map(
    await Promise.all(
      order.shipmentDetails
        .filter((s) => s.mode === 'pickup')
        .map(async (s) => [s.id, await pickupSlots(db(), user.userId, s.id)] as const),
    ),
  );
  // Opened from the mobile app through a handoff (D-085): offer the way back.
  const fromApp = (await cookies()).get('gk_app')?.value === '1';

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {sp.placed && (
        <p
          role="status"
          className="rounded-md bg-success/10 p-3 font-medium text-success"
          data-testid="order-placed"
        >
          {t.orders.placed}
        </p>
      )}
      {sp.placed && !fromApp && <PushToggle publicKey={await webPushPublicKey()} compact />}
      {fromApp && (
        <a
          href={`gurukulam://orders/${order.orderNo}`}
          className="block rounded-md bg-brand-600 p-3 text-center font-semibold text-white"
          data-testid="back-to-app"
        >
          {t.orders.backToApp}
        </a>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold" data-testid="order-no">
          {format(t.orders.orderNo, { no: order.orderNo })}
        </h1>
        <Badge tone="info">{t.orders.status[order.status]}</Badge>
      </div>
      <p className="text-sm text-ink-500">
        {format(t.orders.placedOn, { date: placedText(order.placedAt) })}
      </p>

      {order.shipmentDetails.map((s) => (
        <Card key={s.id} className="space-y-3" data-testid="shipment">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">{format(t.orders.shipment, { no: s.shipmentNo })}</h2>
            <Badge>{t.orders.shipmentStatus[s.status]}</Badge>
          </div>
          <p className="text-sm text-ink-700">
            {s.mode === 'pickup'
              ? format(t.cart.pickupAt, { name: s.location.schoolName ?? s.location.name })
              : `${s.mode === 'own_delivery' ? t.catalog.ownDelivery : t.catalog.courier} · ${format(t.orders.eta, { eta: etaRange(s.etaMinDate, s.etaMaxDate) })}`}
          </p>
          {s.mode === 'pickup' && s.pickupWindow && (
            <p className="text-sm text-ink-700">
              {format(t.orders.pickupWindow, {
                from: shortDate(s.pickupWindow.readyDate),
                until: shortDate(s.pickupWindow.collectBy),
              })}
              <span className="block text-ink-500">
                {format(t.orders.storeHours, { address: s.location.address })}
              </span>
            </p>
          )}
          {slots.get(s.id)?.enabled && (
            <SlotPicker plan={slots.get(s.id)!} shipmentId={s.id} orderNo={order.orderNo} />
          )}
          {s.pickupCode && (
            <div className="flex flex-wrap items-center gap-4 rounded-md border border-brand-600 bg-brand-50 p-3">
              <div
                className="h-40 w-40 bg-white"
                aria-label={t.orders.pickupCode}
                data-testid="pickup-qr"
                role="img"
                dangerouslySetInnerHTML={{ __html: qr.get(s.id) ?? '' }}
              />
              <div className="space-y-1">
                <p className="text-sm font-medium">{t.orders.pickupCode}</p>
                <p className="font-mono text-3xl tracking-widest" data-testid="pickup-code">
                  {s.pickupCode}
                </p>
                <p className="max-w-xs text-xs text-ink-700">
                  {format(t.orders.pickupCodeHint, {
                    name: s.location.schoolName ?? s.location.name,
                  })}
                </p>
              </div>
            </div>
          )}
          {!s.pickupCode && s.pickupHint && s.mode === 'pickup' && (
            <p className="text-sm text-ink-500">
              {format(t.orders.pickupHintOnly, { hint: s.pickupHint })}
            </p>
          )}
          {s.deliveryOtp && (
            <div
              className="flex flex-wrap items-center gap-4 rounded-md border border-brand-600 bg-brand-50 p-3"
              data-testid="delivery-otp"
            >
              {qr.get(s.id) && (
                <div
                  className="h-40 w-40 bg-white"
                  aria-label={t.orders.deliveryQr}
                  data-testid="delivery-qr"
                  role="img"
                  dangerouslySetInnerHTML={{ __html: qr.get(s.id) ?? '' }}
                />
              )}
              <div className="space-y-1">
                <p className="text-sm font-medium">{t.orders.deliveryOtp}</p>
                <p className="font-mono text-3xl tracking-widest">{s.deliveryOtp}</p>
                <p className="max-w-xs text-xs text-ink-700">{t.orders.deliveryOtpHint}</p>
              </div>
            </div>
          )}
          {s.courier && (
            <div className="space-y-1 text-sm" data-testid="courier-tracking">
              <p className="font-medium">{t.orders.courierTitle}</p>
              <p>
                {format(t.orders.courierAwb, {
                  courier: s.courier.courierName ?? '',
                  awb: s.courier.awb,
                })}
              </p>
              {s.courier.trackingUrl && (
                <a
                  href={s.courier.trackingUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-brand-700 underline"
                >
                  {t.orders.courierTrack}
                </a>
              )}
              {s.tracking.length === 0 ? (
                <p className="text-ink-500">{t.orders.courierNoScans}</p>
              ) : (
                <ol
                  className="space-y-0.5 border-l border-ink-200 pl-3"
                  data-testid="courier-scans"
                >
                  {s.tracking.map((e, i) => (
                    <li key={i}>
                      <span className="text-ink-500">{dateTime(e.at)}</span> · {e.status}
                      {e.location ? ` — ${e.location}` : ''}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
          {s.rescheduledFor && s.status === 'rescheduled' && (
            <p className="text-sm text-ink-700">
              {format(t.orders.rescheduledFor, { date: shortDate(s.rescheduledFor) })}
            </p>
          )}
          <ul className="divide-y divide-ink-100 text-sm">
            {s.items.map((si) => {
              const it = itemById.get(si.orderItemId);
              if (!it) return null;
              return (
                <li key={si.orderItemId} className="flex justify-between gap-2 py-2">
                  <span>
                    {it.productName}
                    {it.skuTitle && it.skuTitle !== 'Standard' ? ` (${it.skuTitle})` : ''} ×{' '}
                    {si.quantity}
                    {it.isKit && it.components.length > 0 && (
                      <span className="block text-xs text-ink-500">
                        {t.orders.kitIncludes}:{' '}
                        {it.components
                          .filter((c) => c.selected)
                          .map((c) => `${c.title} × ${c.quantity}`)
                          .join(', ')}
                      </span>
                    )}
                  </span>
                  <span>{formatInr(it.lineTotalPaise)}</span>
                </li>
              );
            })}
          </ul>
          {s.invoiceNo && (
            <a
              href={`/api/v1/orders/${order.orderNo}/shipments/${s.id}/invoice`}
              className="inline-block text-sm text-brand-700 underline"
              data-testid="invoice-link"
            >
              {format(t.orders.invoice, { no: s.invoiceNo })}
            </a>
          )}
          {s.events.length > 1 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-ink-700">{t.orders.timeline}</summary>
              <ol className="mt-1 space-y-0.5" data-testid="order-timeline">
                {s.events.map((e, i) => (
                  <li key={i}>
                    <span className="text-ink-500">{dateTime(e.at)}</span> ·{' '}
                    {t.orders.shipmentStatus[e.status]}
                    {e.note ? ` — ${e.note}` : ''}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </Card>
      ))}

      <OrderActions order={order} />

      <Card className="space-y-2 text-sm">
        <h2 className="font-semibold">{t.orders.priceDetails}</h2>
        <dl className="space-y-1">
          <div className="flex justify-between">
            <dt>{t.cart.itemsTotal}</dt>
            <dd>{formatInr(order.subtotalPaise)}</dd>
          </div>
          {order.offerDiscountPaise > 0 && (
            <div className="flex justify-between text-success">
              <dt>{t.cart.offers}</dt>
              <dd>− {formatInr(order.offerDiscountPaise)}</dd>
            </div>
          )}
          {order.couponDiscountPaise > 0 && (
            <div className="flex justify-between text-success">
              <dt>{t.cart.couponDiscount}</dt>
              <dd>− {formatInr(order.couponDiscountPaise)}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt>{t.cart.deliveryFee}</dt>
            <dd>{order.shippingPaise ? formatInr(order.shippingPaise) : t.cart.free}</dd>
          </div>
          <div className="flex justify-between border-t border-ink-300 pt-1 font-semibold">
            <dt>{t.cart.total}</dt>
            <dd data-testid="order-total">{formatInr(order.totalPaise)}</dd>
          </div>
        </dl>
        <p className="text-ink-500">
          {t.orders.payment}: {t.orders.paymentModes[order.paymentMode]}
        </p>
        {order.address && (
          <p className="text-ink-700">
            <span className="font-medium">{t.orders.deliverTo}:</span> {order.address.name},{' '}
            {order.address.line1}, {order.address.city} {order.address.pincode}
          </p>
        )}
      </Card>
      <Link href={'/account/orders' as Route} className="text-sm text-brand-700 underline">
        {t.orders.title}
      </Link>
    </div>
  );
}

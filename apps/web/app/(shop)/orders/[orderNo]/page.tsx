import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import {
  deliveryQrPayload,
  DomainError,
  exchangeOptions,
  getMyOrder,
  listChildren,
  liveTracking,
  type OrderDetail,
  deliverySlots,
  myHelpRequests,
  myQueueToken,
  pickupSlots,
  scratchStatus,
} from '@gk/core';
import { Badge } from '@gk/ui';
import {
  CheckIcon,
  ChevronLeftIcon,
  ClockIcon,
  PinIcon,
  ReceiptIcon,
  StoreIcon,
  TruckIcon,
  WalletIcon,
} from '@/components/icons';
import { ShipmentProgress, stepsFor } from '@/components/orders/shipment-progress';
import { formatInr, shortDate } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { etaRange, pickupQrPayload, placedText } from '@/lib/order-format';
import { payOnlineAction } from '@/app/actions/payment-links';
import { ReorderCard } from '@/components/account/reorder-card';
import { ScratchCard } from '@/components/discover/scratch-card';
import { OrderActions } from '@/components/fulfilment/order-actions';
import { PushToggle } from '@/components/pwa/push-toggle';
import { SlotPicker } from '@/components/growth/slot-picker';
import { QueueCard } from '@/components/queue/queue-card';
import { ExchangeCard } from '@/components/fulfilment/exchange-card';
import { HelpCard } from '@/components/help/help-card';
import { dateTime } from '@/lib/inventory-format';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { webPushPublicKey } from '@/server/services';
import { PdfLink } from '@/components/pdf-link';
import { LiveMap } from '@/components/tracking/live-map';

export const metadata: Metadata = { title: 'Order', robots: { index: false } };
export const dynamic = 'force-dynamic';

type Tone = 'info' | 'success' | 'warning' | 'neutral' | 'danger';

const ORDER_TONE: Record<OrderDetail['status'], Tone> = {
  placed: 'info',
  confirmed: 'info',
  partially_shipped: 'warning',
  shipped: 'warning',
  partially_delivered: 'warning',
  delivered: 'success',
  cancelled: 'neutral',
  returned: 'neutral',
};

const SHIPMENT_TONE: Partial<Record<OrderDetail['shipmentDetails'][number]['status'], Tone>> = {
  ready_for_pickup: 'success',
  delivered: 'success',
  delivery_failed: 'warning',
  rescheduled: 'warning',
  ndr: 'warning',
  rejected_at_door: 'danger',
  rto_initiated: 'warning',
  rto_delivered: 'neutral',
  expired: 'neutral',
  cancelled: 'neutral',
};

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
  // Delivery windows (D-165), only where the store offers them.
  const windows = new Map(
    await Promise.all(
      order.shipmentDetails
        .filter((s) => s.mode === 'own_delivery')
        .map(async (s) => [s.id, await deliverySlots(db(), user.userId, s.id)] as const),
    ),
  );
  // Queue tokens at the pickup desk (D-164), for pickups that are ready now.
  const tokens = new Map(
    await Promise.all(
      order.shipmentDetails
        .filter((s) => s.mode === 'pickup' && s.status === 'ready_for_pickup')
        .map(
          async (s) =>
            [s.id, await myQueueToken(db(), { userId: user.userId, shipmentId: s.id })] as const,
        ),
    ),
  );
  // Live tracking (D-205) for own deliveries that are on the way now.
  const lives = new Map(
    await Promise.all(
      order.shipmentDetails
        .filter((s) => s.mode === 'own_delivery' && s.status === 'out_for_delivery')
        .map(async (s) => [s.id, await liveTracking(db(), user.userId, s.id)] as const),
    ),
  );
  // Uniform size exchanges (D-167).
  const exchanges = await exchangeOptions(db(), user.userId, order.orderNo, {
    pepper: env().CODE_PEPPER,
  });
  const kids = await listChildren(db(), user.userId);
  // Help requests (D-174).
  const help = await myHelpRequests(db(), user.userId, order.orderNo);
  // Scratch card after a first order (D-187).
  const scratch = await scratchStatus(db(), user.userId, order.orderNo);
  // Opened from the mobile app through a handoff (D-085): offer the way back.
  const fromApp = (await cookies()).get('gk_app')?.value === '1';

  const placed = Boolean(sp.placed);
  return (
    <div className="space-y-5">
      {fromApp && (
        <a
          href={`penpencil://orders/${order.orderNo}`}
          className="flex h-12 items-center justify-center rounded-full bg-brand-600 font-semibold text-white shadow-sm"
          data-testid="back-to-app"
        >
          {t.orders.backToApp}
        </a>
      )}
      <Link
        href={'/account/orders' as Route}
        className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"
      >
        <ChevronLeftIcon className="size-4" />
        {t.orders.backToOrders}
      </Link>

      <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-ink-900 via-accent-900 to-accent-700 p-5 text-white shadow-card sm:p-7">
        <span
          aria-hidden="true"
          className="absolute -top-24 -right-16 size-72 rounded-full bg-white/10 blur-3xl"
        />
        {placed && (
          <p
            role="status"
            className="relative mb-4 flex items-center gap-2 rounded-2xl bg-success/90 px-4 py-3 font-semibold text-white shadow-sm"
            data-testid="order-placed"
          >
            <CheckIcon className="size-5 shrink-0" />
            {t.orders.placed}
          </p>
        )}
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1
                className="font-display text-2xl font-extrabold text-white sm:text-3xl"
                data-testid="order-no"
              >
                {format(t.orders.orderNo, { no: order.orderNo })}
              </h1>
              <Badge tone={ORDER_TONE[order.status]}>{t.orders.status[order.status]}</Badge>
            </div>
            <p className="flex items-center gap-1.5 text-sm text-white/75">
              <ClockIcon className="size-4" />
              {format(t.orders.placedOn, { date: placedText(order.placedAt) })}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs font-semibold text-white/70">{t.orders.total}</p>
            <p className="font-display text-3xl font-extrabold tabular-nums">
              {formatInr(order.totalPaise)}
            </p>
          </div>
        </div>
      </section>
      {placed && !fromApp && <PushToggle publicKey={await webPushPublicKey()} compact />}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="min-w-0 space-y-5">
          {order.shipmentDetails.map((s) => {
            const steps = stepsFor(s.mode, s.status);
            const where = s.location.schoolName ?? s.location.name;
            const ModeIcon = s.mode === 'pickup' ? StoreIcon : TruckIcon;
            return (
              <section
                key={s.id}
                className="space-y-4 rounded-3xl bg-white p-4 shadow-card ring-1 ring-ink-300/60 sm:p-5"
                data-testid="shipment"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-100 to-accent-100 text-brand-700">
                      <ModeIcon className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="font-display font-extrabold text-ink-900">
                        {format(t.orders.shipment, { no: s.shipmentNo })}
                      </h2>
                      <p className="text-sm text-ink-700">
                        {s.mode === 'pickup'
                          ? format(t.cart.pickupAt, { name: where })
                          : `${s.mode === 'own_delivery' ? t.catalog.ownDelivery : t.catalog.courier} · ${format(t.orders.eta, { eta: etaRange(s.etaMinDate, s.etaMaxDate) })}`}
                      </p>
                    </div>
                  </div>
                  <Badge tone={SHIPMENT_TONE[s.status] ?? 'info'}>
                    {t.orders.shipmentStatus[s.status]}
                  </Badge>
                </div>

                {steps && <ShipmentProgress labels={steps.labels} reached={steps.reached} />}

                {s.pickupCode && (
                  <CodePanel
                    title={t.orders.pickupCode}
                    hint={format(t.orders.pickupCodeHint, { name: where })}
                    code={
                      <p
                        className="font-mono text-4xl font-bold tracking-[0.2em]"
                        data-testid="pickup-code"
                      >
                        {s.pickupCode}
                      </p>
                    }
                    qr={qr.get(s.id)}
                    qrLabel={t.orders.pickupCode}
                    qrTestId="pickup-qr"
                  />
                )}
                {s.duePaise > 0 && (
                  <form
                    action={payOnlineAction.bind(null, s.id)}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-br from-accent-50 to-white px-4 py-3 text-sm ring-1 ring-accent-100"
                    data-testid="pay-online"
                  >
                    <span>
                      <span className="block font-semibold text-ink-900">
                        {format(t.paymentLinks.pay, { amount: formatInr(s.duePaise) })}
                      </span>
                      <span className="text-ink-500">{t.paymentLinks.payOnlineHint}</span>
                    </span>
                    <button
                      type="submit"
                      className="h-10 rounded-full bg-ink-900 px-5 font-semibold text-white hover:bg-ink-700"
                    >
                      {t.paymentLinks.payOnline}
                    </button>
                  </form>
                )}
                {!s.pickupCode &&
                  s.mode === 'pickup' &&
                  ['awaiting_transfer', 'awaiting_stock', 'confirmed', 'packing'].includes(
                    s.status,
                  ) && (
                    <p className="text-sm text-ink-500" data-testid="pickup-code-soon">
                      {t.orders.pickupCodeSoon}
                    </p>
                  )}
                {!s.deliveryOtp &&
                  s.mode !== 'pickup' &&
                  [
                    'awaiting_transfer',
                    'awaiting_stock',
                    'confirmed',
                    'packing',
                    'ready_to_ship',
                    'rescheduled',
                    'awb_assigned',
                    'picked_up_by_courier',
                    'in_transit',
                    'ndr',
                  ].includes(s.status) && (
                    <p className="text-sm text-ink-500" data-testid="delivery-code-soon">
                      {t.orders.deliveryCodeSoon}
                    </p>
                  )}

                {s.mode === 'pickup' && s.pickupWindow && (
                  <div className="flex items-start gap-2.5 rounded-2xl bg-canvas px-4 py-3 text-sm ring-1 ring-ink-300/50">
                    <PinIcon className="mt-0.5 size-4 shrink-0 text-brand-600" />
                    <p className="text-ink-700">
                      <span className="block font-semibold text-ink-900">
                        {format(t.orders.pickupWindow, {
                          from: shortDate(s.pickupWindow.readyDate),
                          until: shortDate(s.pickupWindow.collectBy),
                        })}
                      </span>
                      {format(t.orders.storeHours, { address: s.location.address })}
                    </p>
                  </div>
                )}
                {slots.get(s.id)?.enabled && (
                  <SlotPicker plan={slots.get(s.id)!} shipmentId={s.id} orderNo={order.orderNo} />
                )}
                {windows.get(s.id)?.enabled && (
                  <SlotPicker
                    plan={windows.get(s.id)!}
                    shipmentId={s.id}
                    orderNo={order.orderNo}
                    kind="delivery"
                  />
                )}
                {tokens.has(s.id) && (
                  <QueueCard
                    token={tokens.get(s.id) ?? null}
                    orderNo={order.orderNo}
                    shipmentId={s.id}
                  />
                )}

                {lives.get(s.id)?.active && (
                  <LiveMap shipmentId={s.id} initial={lives.get(s.id)!} />
                )}

                {s.deliveryOtp && (
                  <CodePanel
                    testId="delivery-otp"
                    title={t.orders.deliveryOtp}
                    hint={t.orders.deliveryOtpHint}
                    code={
                      <p className="font-mono text-4xl font-bold tracking-[0.2em]">
                        {s.deliveryOtp}
                      </p>
                    }
                    qr={qr.get(s.id)}
                    qrLabel={t.orders.deliveryQr}
                    qrTestId="delivery-qr"
                  />
                )}

                {s.courier && (
                  <div
                    className="space-y-2 rounded-2xl bg-canvas p-4 text-sm ring-1 ring-ink-300/50"
                    data-testid="courier-tracking"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-ink-900">{t.orders.courierTitle}</p>
                      {s.courier.trackingUrl && (
                        <a
                          href={s.courier.trackingUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-brand-700 hover:underline"
                        >
                          {t.orders.courierTrack} →
                        </a>
                      )}
                    </div>
                    <p className="text-ink-700">
                      {format(t.orders.courierAwb, {
                        courier: s.courier.courierName ?? '',
                        awb: s.courier.awb,
                      })}
                    </p>
                    {s.tracking.length === 0 ? (
                      <p className="text-ink-500">{t.orders.courierNoScans}</p>
                    ) : (
                      <Timeline
                        testId="courier-scans"
                        rows={s.tracking.map((e) => ({
                          at: e.at,
                          text: `${e.status}${e.location ? ` — ${e.location}` : ''}`,
                        }))}
                      />
                    )}
                  </div>
                )}
                {s.rescheduledFor && s.status === 'rescheduled' && (
                  <p className="rounded-2xl bg-warning/10 px-4 py-3 text-sm font-medium text-warning">
                    {format(t.orders.rescheduledFor, { date: shortDate(s.rescheduledFor) })}
                  </p>
                )}

                <div>
                  <p className="mb-2 text-xs font-bold tracking-[0.12em] text-ink-500 uppercase">
                    {t.orders.itemsIn}
                  </p>
                  <ul className="divide-y divide-ink-100 rounded-2xl ring-1 ring-ink-300/50">
                    {s.items.map((si) => {
                      const it = itemById.get(si.orderItemId);
                      if (!it) return null;
                      return (
                        <li
                          key={si.orderItemId}
                          className="flex items-start justify-between gap-3 px-4 py-3 text-sm"
                        >
                          <span className="min-w-0">
                            <span className="font-medium text-ink-900">
                              {it.productName}
                              {it.skuTitle && it.skuTitle !== 'Standard' ? ` (${it.skuTitle})` : ''}
                            </span>
                            <span className="ml-2 rounded-full bg-canvas px-2 py-0.5 text-xs font-bold text-ink-700 tabular-nums ring-1 ring-ink-300/60">
                              × {si.quantity}
                            </span>
                            {it.isKit && it.components.length > 0 && (
                              <span className="mt-1 block text-xs text-ink-500">
                                {t.orders.kitIncludes}:{' '}
                                {it.components
                                  .filter((c) => c.selected)
                                  .map((c) => `${c.title} × ${c.quantity}`)
                                  .join(', ')}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums">
                            {formatInr(it.lineTotalPaise)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  {s.invoiceNo ? (
                    <PdfLink
                      href={`/api/v1/orders/${order.orderNo}/shipments/${s.id}/invoice`}
                      name={format(t.orders.invoice, { no: s.invoiceNo })}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-canvas px-4 text-sm font-semibold text-ink-900 ring-1 ring-ink-300/70 hover:ring-brand-400"
                      testId="invoice-link"
                    >
                      <ReceiptIcon className="size-4 text-brand-600" />
                      {format(t.orders.invoice, { no: s.invoiceNo })}
                    </PdfLink>
                  ) : (
                    <span />
                  )}
                </div>
                {s.events.length > 1 && (
                  <details className="group text-sm">
                    <summary className="cursor-pointer font-semibold text-brand-700">
                      {t.orders.timeline}
                    </summary>
                    <div className="mt-3">
                      <Timeline
                        testId="order-timeline"
                        rows={s.events.map((e) => ({
                          at: e.at,
                          text: `${t.orders.shipmentStatus[e.status]}${e.note ? ` — ${e.note}` : ''}`,
                        }))}
                      />
                    </div>
                  </details>
                )}
              </section>
            );
          })}

          <ExchangeCard plan={exchanges} orderNo={order.orderNo} />
          <OrderActions order={order} />
          <HelpCard
            orderNo={order.orderNo}
            threads={help}
            shipments={order.shipmentDetails.map((s) => ({ id: s.id, shipmentNo: s.shipmentNo }))}
          />
        </div>

        <aside className="space-y-5 lg:sticky lg:top-24">
          <section className="space-y-3 rounded-3xl bg-white p-5 text-sm shadow-card ring-1 ring-ink-300/60">
            <h2 className="font-display text-lg font-extrabold text-ink-900">
              {t.orders.priceDetails}
            </h2>
            <dl className="space-y-2">
              <div className="flex justify-between">
                <dt className="text-ink-700">{t.cart.itemsTotal}</dt>
                <dd className="tabular-nums">{formatInr(order.subtotalPaise)}</dd>
              </div>
              {order.offerDiscountPaise > 0 && (
                <div className="flex justify-between text-success">
                  <dt>{t.cart.offers}</dt>
                  <dd className="tabular-nums">− {formatInr(order.offerDiscountPaise)}</dd>
                </div>
              )}
              {order.couponDiscountPaise > 0 && (
                <div className="flex justify-between text-success">
                  <dt>{t.cart.couponDiscount}</dt>
                  <dd className="tabular-nums">− {formatInr(order.couponDiscountPaise)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-ink-700">{t.cart.deliveryFee}</dt>
                <dd className="tabular-nums">
                  {order.shippingPaise ? formatInr(order.shippingPaise) : t.cart.free}
                </dd>
              </div>
              <div className="flex items-baseline justify-between border-t border-dashed border-ink-300 pt-3">
                <dt className="font-semibold text-ink-900">{t.cart.total}</dt>
                <dd
                  className="font-display text-xl font-extrabold tabular-nums"
                  data-testid="order-total"
                >
                  {formatInr(order.totalPaise)}
                </dd>
              </div>
              {order.creditPaise > 0 && (
                <div className="flex justify-between text-ink-700" data-testid="order-credit">
                  <dt>{t.checkout.credit.paid}</dt>
                  <dd className="tabular-nums">{formatInr(order.creditPaise)}</dd>
                </div>
              )}
            </dl>
            <p className="flex items-center gap-2 rounded-2xl bg-canvas px-3 py-2.5 text-ink-700 ring-1 ring-ink-300/50">
              <WalletIcon className="size-4 text-brand-600" />
              {t.orders.payment}:{' '}
              <span className="font-semibold text-ink-900">
                {t.orders.paymentModes[order.paymentMode]}
              </span>
            </p>
            {order.address && (
              <p
                data-testid="order-address"
                className="flex items-start gap-2 rounded-2xl bg-canvas px-3 py-2.5 text-ink-700 ring-1 ring-ink-300/50"
              >
                <PinIcon className="mt-0.5 size-4 shrink-0 text-brand-600" />
                <span>
                  <span className="block font-semibold text-ink-900">{t.orders.deliverTo}</span>
                  {order.address.name}, {order.address.line1}, {order.address.city}{' '}
                  {order.address.pincode}
                </span>
              </p>
            )}
          </section>
          {scratch.eligible && <ScratchCard orderNo={order.orderNo} initial={scratch.prize} />}
          <ReorderCard orderNo={order.orderNo} kids={kids} />
        </aside>
      </div>
    </div>
  );
}

/** Pickup or delivery code with its QR: the thing a shopper shows at the desk or door. */
function CodePanel({
  title,
  hint,
  code,
  qr,
  qrLabel,
  qrTestId,
  testId,
}: {
  title: string;
  hint: string;
  code: React.ReactNode;
  qr?: string;
  qrLabel: string;
  qrTestId: string;
  testId?: string;
}) {
  return (
    <div
      className="flex flex-col items-center gap-4 rounded-3xl bg-gradient-to-br from-brand-50 via-white to-accent-50 p-4 ring-1 ring-brand-200 sm:flex-row sm:items-center"
      data-testid={testId}
    >
      {qr && (
        <div
          className="size-40 shrink-0 rounded-2xl bg-white p-1.5 shadow-sm ring-1 ring-ink-300/60"
          aria-label={qrLabel}
          data-testid={qrTestId}
          role="img"
          dangerouslySetInnerHTML={{ __html: qr }}
        />
      )}
      <div className="space-y-1 text-center sm:text-left">
        <p className="text-xs font-bold tracking-[0.12em] text-brand-700 uppercase">{title}</p>
        {code}
        <p className="max-w-xs text-xs text-ink-700">{hint}</p>
      </div>
    </div>
  );
}

/** A vertical list of dated steps, newest last. */
function Timeline({ rows, testId }: { rows: { at: string; text: string }[]; testId: string }) {
  return (
    <ol className="space-y-3 border-l-2 border-ink-200 pl-4" data-testid={testId}>
      {rows.map((r, i) => (
        <li key={i} className="relative">
          <span
            aria-hidden="true"
            className={`absolute top-1 -left-[1.4rem] size-3 rounded-full ring-4 ring-white ${
              i === rows.length - 1 ? 'bg-brand-600' : 'bg-ink-300'
            }`}
          />
          <span className="block text-xs text-ink-500">{dateTime(r.at)}</span>
          <span className="font-medium text-ink-900">{r.text}</span>
        </li>
      ))}
    </ol>
  );
}

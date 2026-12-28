import Link from 'next/link';
import type { Route } from 'next';
import type { CourierOptions, ShipmentDetailView } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import {
  assignAgentAction,
  cancelShipmentAction,
  dispatchAction,
  fallbackAction,
  markPackedAction,
  reallocateAction,
  rescheduleAction,
  resendOtpAction,
  startPackingAction,
} from '@/app/actions/fulfilment';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Select } from '@/components/admin/fields';
import { shortDate } from '@/lib/catalog-format';
import { shipmentTone, telHref } from '@/lib/fulfilment-format';
import { format, t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { proofUrl } from '@/lib/proof-url';
import { CourierCard } from './courier-card';
import { PaymentLinkCard } from './payment-link-card';
import { ReturnCard } from './return-card';
import { PdfLink } from '@/components/pdf-link';

const CLOSED = new Set(['delivered', 'cancelled', 'expired', 'rto_delivered']);

const Hidden = ({ v }: { v: ShipmentDetailView }) => (
  <>
    <input type="hidden" name="shipmentId" value={v.id} />
    <input type="hidden" name="version" value={v.version} />
  </>
);

/**
 * One shipment with the actions the viewer may take (store panel and admin). Buttons appear
 * only for moves the state machine allows this viewer; the server checks again.
 */
export function ShipmentPanel({
  v,
  context,
  stores = [],
  pickupDesk,
  courier = null,
  simulateScans = false,
}: {
  v: ShipmentDetailView;
  context: 'store' | 'admin';
  stores?: { id: string; name: string }[];
  pickupDesk?: string;
  courier?: CourierOptions | null;
  simulateScans?: boolean;
}) {
  const staff = v.as.includes('staff') || v.as.includes('admin');
  const admin = v.as.includes('admin') && context === 'admin';
  const canAssign =
    staff &&
    v.mode === 'own_delivery' &&
    [
      'awaiting_transfer',
      'awaiting_stock',
      'confirmed',
      'packing',
      'delivery_failed',
      'rescheduled',
    ].includes(v.status);
  return (
    <div className="space-y-4" data-testid="shipment-panel">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold" data-testid="shipment-no">
            {format(t.fulfilment.shipment, { no: v.shipmentNo })}
          </h1>
          <p className="text-sm text-ink-500">
            {format(t.fulfilment.order, { no: v.orderNo })} · {t.fulfilment.modes[v.mode]} ·{' '}
            {v.locationName} · {dateTime(v.placedAt)}
            {v.paymentMode === 'cod' ? ' · COD' : ''}
          </p>
        </div>
        <Badge tone={shipmentTone(v.status)} data-testid="shipment-status">
          {t.orders.shipmentStatus[v.status]}
        </Badge>
      </div>

      <Card className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <p className="font-medium">{t.fulfilment.customer}</p>
          <p>{v.customerName}</p>
          {v.customerPhone && (
            <a href={telHref(v.customerPhone)} className="text-brand-700 underline">
              {v.customerPhone}
            </a>
          )}
        </div>
        {v.address && v.mode !== 'pickup' && (
          <div>
            <p className="font-medium">{t.fulfilment.address}</p>
            <p>
              {v.address.line1}
              {v.address.line2 ? `, ${v.address.line2}` : ''}
              {v.address.landmark ? ` (${v.address.landmark})` : ''}, {v.address.city}{' '}
              {v.address.pincode}
            </p>
          </div>
        )}
        {v.mode === 'pickup' && (
          <div>
            {v.collectBy && (
              <p>{format(t.fulfilment.collectBy, { date: shortDate(v.collectBy) })}</p>
            )}
            {v.codeHint && <p>{format(t.fulfilment.codeHint, { hint: v.codeHint })}</p>}
            {v.codeLockedUntil && (
              <p className="text-danger">
                {format(t.fulfilment.lockedUntil, { time: dateTime(v.codeLockedUntil) })}
              </p>
            )}
          </div>
        )}
        {v.mode === 'own_delivery' && (
          <div>
            <p className="font-medium">{t.fulfilment.agent}</p>
            <p>{v.agentName ?? t.fulfilment.noAgent}</p>
            {v.rescheduledFor && <p>{shortDate(v.rescheduledFor)}</p>}
          </div>
        )}
      </Card>

      {v.consolidation.length > 0 && (
        <Card className="space-y-1 text-sm">
          {v.consolidation.map((c) => (
            <p key={c.transferId}>
              {format(t.fulfilment.consolidation, {
                no: c.transferNo,
                from: c.from,
                status: c.status,
              })}
            </p>
          ))}
        </Card>
      )}

      <Card>
        <CardTitle>{t.fulfilment.items}</CardTitle>
        <ul className="mt-2 divide-y divide-ink-100 text-sm" data-testid="shipment-items">
          {v.items.map((i) => (
            <li key={i.id} className="flex justify-between gap-2 py-1.5">
              <span>
                {i.name}
                <span className="block text-xs text-ink-500">{i.skuCode}</span>
                {i.openBoxResult === 'rejected' && (
                  <span className="block text-xs text-danger">
                    {t.agent.itemRejected}: {i.rejectReason}
                  </span>
                )}
              </span>
              <span className="tabular-nums">× {i.quantity}</span>
            </li>
          ))}
        </ul>
        <div className="mt-2 text-sm">
          <PdfLink
            href={`/api/v1/shipments/${v.id}/packing-slip`}
            name={t.fulfilment.packingSlip}
            className="text-brand-700 underline"
            testId="packing-slip"
          />
        </div>
      </Card>

      <div className="flex flex-wrap gap-3">
        {v.next.includes('packing') && (
          <AdminForm action={startPackingAction} submitLabel={t.fulfilment.startPacking}>
            <Hidden v={v} />
          </AdminForm>
        )}
        {(v.next.includes('ready_for_pickup') || v.next.includes('ready_to_ship')) && (
          <AdminForm
            action={markPackedAction}
            submitLabel={v.mode === 'pickup' ? t.fulfilment.markReady : t.fulfilment.markPacked}
          >
            <Hidden v={v} />
          </AdminForm>
        )}
        {v.next.includes('out_for_delivery') && v.agentId && (
          <AdminForm action={dispatchAction} submitLabel={t.fulfilment.dispatch}>
            <Hidden v={v} />
          </AdminForm>
        )}
        {v.status === 'ready_for_pickup' && pickupDesk && (
          <Link
            href={`${pickupDesk}?ref=${encodeURIComponent(v.shipmentNo)}` as Route}
            className="self-center text-sm text-brand-700 underline"
          >
            {t.fulfilment.verifyTitle}
          </Link>
        )}
      </div>

      {staff && v.paymentMode === 'pay_at_store' && v.duePaise > 0 && !CLOSED.has(v.status) && (
        <PaymentLinkCard shipmentId={v.id} orderNo={v.orderNo} duePaise={v.duePaise} />
      )}
      {v.mode === 'courier' &&
        (v.courier || v.status === 'ready_to_ship' || v.status === 'awb_assigned') && (
          <CourierCard v={v} options={courier} admin={admin} simulate={simulateScans} />
        )}

      {staff && v.status === 'out_for_delivery' && v.otpSendsLeft != null && (
        <Card data-testid="resend-code">
          <CardTitle>{t.fulfilment.deliveryCode}</CardTitle>
          <p className="text-xs text-ink-500">
            {format(t.fulfilment.deliveryCodeHint, { hint: v.codeHint ?? '··' })}
          </p>
          {v.otpSendsLeft > 0 ? (
            <AdminForm
              action={resendOtpAction}
              className="mt-2"
              variant="secondary"
              submitLabel={`${t.agent.resend} (${format(t.agent.sendsLeft, { n: v.otpSendsLeft })})`}
            >
              <input type="hidden" name="shipmentId" value={v.id} />
            </AdminForm>
          ) : (
            <p className="mt-2 text-sm text-ink-500">{t.agent.noResendsLeft}</p>
          )}
        </Card>
      )}

      {canAssign && (
        <Card>
          <CardTitle>{t.fulfilment.assignAgent}</CardTitle>
          <AdminForm action={assignAgentAction} className="mt-2 space-y-3">
            <input type="hidden" name="shipmentId" value={v.id} />
            <Select
              name="agentId"
              label={t.fulfilment.agent}
              defaultValue={v.agentId ?? ''}
              options={[
                { value: '', label: t.fulfilment.unassign },
                ...v.agents.map((a) => ({ value: a.id, label: a.name })),
              ]}
            />
          </AdminForm>
        </Card>
      )}

      {v.next.includes('rescheduled') && staff && (
        <Card>
          <CardTitle>{t.agent.reschedule}</CardTitle>
          <AdminForm
            action={rescheduleAction}
            className="mt-2 space-y-3"
            submitLabel={t.agent.reschedule}
          >
            <input type="hidden" name="shipmentId" value={v.id} />
            <Field name="date" type="date" label={t.agent.rescheduleDate} required />
          </AdminForm>
        </Card>
      )}

      {admin && v.status === 'confirmed' && v.mode !== 'pickup' && stores.length > 0 && (
        <Card>
          <CardTitle>{t.fulfilment.reallocate}</CardTitle>
          <p className="text-xs text-ink-500">{t.fulfilment.reallocateHint}</p>
          <AdminForm
            action={reallocateAction}
            className="mt-2 space-y-3"
            submitLabel={t.fulfilment.reallocate}
          >
            <input type="hidden" name="shipmentId" value={v.id} />
            <Select
              name="locationId"
              label={t.fulfilment.reallocateTo}
              options={stores
                .filter((s) => s.id !== v.locationId)
                .map((s) => ({ value: s.id, label: s.name }))}
            />
            <Field name="reason" label={t.fulfilment.reason} id="realloc-reason" required />
          </AdminForm>
        </Card>
      )}

      {admin && v.status === 'out_for_delivery' && (
        <Card>
          <CardTitle>{t.fulfilment.fallback}</CardTitle>
          <p className="text-xs text-ink-500">{t.fulfilment.fallbackHint}</p>
          <AdminForm
            action={fallbackAction}
            encType="multipart/form-data"
            className="mt-2 space-y-3"
            submitLabel={t.fulfilment.fallback}
          >
            <input type="hidden" name="shipmentId" value={v.id} />
            <Field name="reason" label={t.fulfilment.reason} id="fallback-reason" required />
            <label className="block text-sm">
              {t.fulfilment.photos}
              <input
                type="file"
                name="photos"
                accept="image/*"
                multiple
                required
                className="mt-1 block"
              />
            </label>
          </AdminForm>
        </Card>
      )}

      {admin && v.next.includes('cancelled') && (
        <Card>
          <CardTitle>{t.fulfilment.cancelShipment}</CardTitle>
          <AdminForm
            action={cancelShipmentAction}
            className="mt-2 space-y-3"
            variant="danger"
            submitLabel={t.fulfilment.cancelShipment}
          >
            <input type="hidden" name="shipmentId" value={v.id} />
            <Field name="reason" label={t.fulfilment.cancelReason} id="cancel-reason" required />
          </AdminForm>
        </Card>
      )}

      {v.returns.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold">{t.fulfilment.returns}</h2>
          {v.returns.map((r) => (
            <ReturnCard key={r.id} r={r} canAct={staff} />
          ))}
        </div>
      )}

      {v.proofs.length > 0 && (
        <Card>
          <CardTitle>{t.fulfilment.proofs}</CardTitle>
          <ul className="mt-2 space-y-2 text-sm">
            {v.proofs.map((p) => (
              <li key={p.at}>
                {dateTime(p.at)} · {p.otpVerified ? t.fulfilment.otpVerified : p.fallbackReason}
                {p.lat != null && p.lng != null && (
                  <span className="block text-xs text-ink-500">
                    {format(t.fulfilment.gps, { lat: p.lat.toFixed(5), lng: p.lng.toFixed(5) })}
                  </span>
                )}
                <span className="mt-1 flex flex-wrap gap-2">
                  {p.photoKeys.map((k) => (
                    // eslint-disable-next-line @next/next/no-img-element -- private, auth-checked bytes
                    <img
                      key={k}
                      src={proofUrl(k)}
                      alt=""
                      className="h-24 w-24 rounded object-cover"
                    />
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardTitle>{t.fulfilment.timeline}</CardTitle>
        <ol className="mt-2 space-y-1 text-sm" data-testid="shipment-events">
          {v.events.map((e, i) => (
            <li key={i}>
              <span className="text-ink-500">{dateTime(e.at)}</span> ·{' '}
              {t.orders.shipmentStatus[e.to]}
              {e.reason ? ` — ${e.reason}` : ''}
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

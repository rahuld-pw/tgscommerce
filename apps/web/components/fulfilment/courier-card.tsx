import type { CourierOptions, ShipmentDetailView, ShipmentStatus } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import {
  bookCourierAction,
  courierStatusAction,
  handedToCourierAction,
  ndrDecisionAction,
  retryPickupAction,
  simulateScanAction,
} from '@/app/actions/fulfilment';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Select } from '@/components/admin/fields';
import { formatInr, shortDate } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import Link from 'next/link';
import { PdfLink } from '@/components/pdf-link';

const c = t.fulfilment.courier;

const Hidden = ({ v }: { v: ShipmentDetailView }) => (
  <>
    <input type="hidden" name="shipmentId" value={v.id} />
    <input type="hidden" name="version" value={v.version} />
  </>
);

const SCANS = [
  'PICKED UP',
  'IN TRANSIT',
  'OUT FOR DELIVERY',
  'DELIVERED',
  'UNDELIVERED',
  'RTO INITIATED',
  'RTO DELIVERED',
];

/**
 * Courier steps for staff and admins (SPEC §9.4): book or type an AWB, print the label, hand
 * over, NDR decisions, return to origin, manual corrections and courier scans.
 */
export function CourierCard({
  v,
  options,
  admin,
  simulate,
}: {
  v: ShipmentDetailView;
  options: CourierOptions | null;
  admin: boolean;
  simulate: boolean;
}) {
  const staff = v.as.includes('staff') || v.as.includes('admin');
  const info = v.courier;
  // Admin corrections: every forward edge the machine gives admins, except booking/cancel.
  const moves = v.next.filter(
    (s): s is ShipmentStatus => !['cancelled', 'awb_assigned', 'picked_up_by_courier'].includes(s),
  );
  return (
    <Card className="space-y-4" data-testid="courier-card">
      <CardTitle>{c.title}</CardTitle>

      {v.status === 'ready_to_ship' && staff && options && (
        <div className="space-y-4">
          {options.providers.some((p) => p.name === 'fake') && (
            <p
              className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"
              data-testid="test-couriers"
            >
              {c.testCouriers}{' '}
              {admin && (
                <Link href="/admin/integrations" className="font-medium underline">
                  {c.connectCouriers}
                </Link>
              )}
            </p>
          )}
          {options.providers
            .filter((p) => p.books)
            .map((p) => (
              <AdminForm
                key={p.name}
                action={bookCourierAction}
                className="space-y-3"
                submitLabel={format(c.bookWith, { provider: p.label })}
              >
                <Hidden v={v} />
                <input type="hidden" name="provider" value={p.name} />
                {p.default && options.rates.length > 0 && (
                  <Select
                    name="courierId"
                    label={c.courierChoice}
                    options={[
                      { value: '', label: c.recommended },
                      ...options.rates.map((r) => ({
                        value: r.courierId,
                        label: format(c.rate, {
                          name: r.courierName,
                          price: formatInr(r.ratePaise),
                          eta: r.etaDays ? format(c.etaDays, { days: r.etaDays }) : '',
                        }),
                      })),
                    ]}
                  />
                )}
                {p.default && options.ratesError && (
                  <p className="text-xs text-danger">
                    {format(c.ratesFailed, { error: options.ratesError })}
                  </p>
                )}
              </AdminForm>
            ))}
          <details>
            <summary className="cursor-pointer text-sm text-brand-700">{c.manualTitle}</summary>
            <AdminForm
              action={bookCourierAction}
              className="mt-2 space-y-3"
              submitLabel={c.saveAwb}
            >
              <Hidden v={v} />
              <input type="hidden" name="provider" value="manual" />
              <Field name="awb" label={c.awb} id="manual-awb" required />
              <Field name="courierName" label={c.courierName} id="manual-courier" required />
              <Field name="trackingUrl" label={c.trackingUrl} id="manual-url" type="url" />
            </AdminForm>
          </details>
        </div>
      )}

      {info && (
        <div className="space-y-1 text-sm" data-testid="courier-info">
          <p className="font-medium">
            {format(c.awbLine, { courier: info.courierName ?? info.provider, awb: info.awb })}
          </p>
          <p className="text-ink-500">{format(c.provider, { provider: info.provider })}</p>
          {v.status === 'awb_assigned' && (
            <p>
              {info.pickupScheduledFor
                ? format(c.pickupOn, { date: shortDate(info.pickupScheduledFor) })
                : c.pickupMissing}
            </p>
          )}
          {info.provider !== 'manual' && staff && (
            <PdfLink
              href={`/api/v1/shipments/${v.id}/label`}
              name={c.label}
              className="text-brand-700 underline"
            />
          )}
          {info.trackingUrl && (
            <a
              href={info.trackingUrl}
              target="_blank"
              rel="noreferrer"
              className="ml-3 inline-block text-brand-700 underline"
            >
              {t.orders.courierTrack}
            </a>
          )}
          {v.status === 'ndr' && (
            <p className="text-danger" data-testid="ndr-reason">
              {format(c.ndr, { n: info.attempts, reason: info.ndrReason ?? '' })}
            </p>
          )}
          {info.ndrAction && v.status === 'ndr' && (
            <p>
              {format(c.ndrAction, {
                action: c.ndrActions[info.ndrAction as 'reattempt' | 'rto'] ?? info.ndrAction,
              })}
            </p>
          )}
        </div>
      )}

      {v.status === 'awb_assigned' && staff && (
        <div className="flex flex-wrap gap-3">
          <AdminForm action={handedToCourierAction} submitLabel={c.handedOver}>
            <Hidden v={v} />
          </AdminForm>
          {info && info.provider !== 'manual' && !info.pickupScheduledFor && (
            <AdminForm action={retryPickupAction} submitLabel={c.retryPickup} variant="secondary">
              <input type="hidden" name="shipmentId" value={v.id} />
            </AdminForm>
          )}
        </div>
      )}

      {v.status === 'ndr' && admin && (
        <AdminForm action={ndrDecisionAction} className="space-y-3" submitLabel={c.ndrDecide}>
          <input type="hidden" name="shipmentId" value={v.id} />
          <Select
            name="action"
            label={c.ndrChoice}
            options={[
              { value: 'reattempt', label: c.ndrActions.reattempt },
              { value: 'rto', label: c.ndrActions.rto },
            ]}
          />
          <Field name="note" label={c.ndrNote} id="ndr-note" />
        </AdminForm>
      )}

      {v.status === 'rto_initiated' && staff && (
        <AdminForm action={courierStatusAction} className="space-y-3" submitLabel={c.rtoReceived}>
          <Hidden v={v} />
          <input type="hidden" name="to" value="rto_delivered" />
          <p className="text-xs text-ink-500">{c.rtoHint}</p>
          <Field name="reason" label={t.fulfilment.reason} id="rto-reason" required />
        </AdminForm>
      )}

      {admin && info && moves.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-brand-700">{c.move}</summary>
          <p className="text-xs text-ink-500">{c.moveHint}</p>
          <AdminForm action={courierStatusAction} className="mt-2 space-y-3" submitLabel={c.move}>
            <Hidden v={v} />
            <Select
              name="to"
              label={c.moveTo}
              options={moves.map((s) => ({ value: s, label: t.orders.shipmentStatus[s] }))}
            />
            <Field name="reason" label={t.fulfilment.reason} id="move-reason" required />
          </AdminForm>
        </details>
      )}

      {simulate && admin && info?.provider === 'fake' && (
        <AdminForm
          action={simulateScanAction}
          className="space-y-3 rounded border border-dashed border-ink-300 p-3"
          submitLabel={c.simulateScan}
        >
          <p className="text-xs text-ink-500">{c.simulate}</p>
          <input type="hidden" name="shipmentId" value={v.id} />
          <input type="hidden" name="awb" value={info.awb} />
          <Select
            name="label"
            label={c.simulateScan}
            options={SCANS.map((s) => ({ value: s, label: s }))}
          />
        </AdminForm>
      )}

      {info && (
        <div>
          <p className="text-sm font-medium">{c.scans}</p>
          {v.tracking.length === 0 ? (
            <p className="text-sm text-ink-500">{c.noScans}</p>
          ) : (
            <ol className="mt-1 space-y-1 text-sm" data-testid="courier-scans">
              {v.tracking.map((e, i) => (
                <li key={i}>
                  <span className="text-ink-500">{dateTime(e.at)}</span> · {e.providerStatus}
                  {e.location ? ` — ${e.location}` : ''}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </Card>
  );
}

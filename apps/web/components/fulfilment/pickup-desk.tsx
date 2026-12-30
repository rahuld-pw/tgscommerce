'use client';

import { useActionState, useState } from 'react';
import { Button, Input, Label } from '@gk/ui';
import { handoverAction, verifyPickupAction } from '@/app/actions/fulfilment';
import { AdminForm } from '@/components/admin/admin-form';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

/**
 * Two steps: verify the code (no change), then confirm the handover (the code is checked again
 * and used up). A scanner that types "GKPICKUP:<shipment>:<code>" into the code box works too.
 */
const S = t.growth.store;

export function PickupDesk({ locationId, defaultRef }: { locationId: string; defaultRef: string }) {
  const [state, action, pending] = useActionState(verifyPickupAction, null);
  const match = state?.ok ? state.match : undefined;
  const [method, setMethod] = useState<'cash' | 'upi'>('cash');
  return (
    <div className="space-y-4">
      <form action={action} className="space-y-3" data-testid="pickup-verify">
        <input type="hidden" name="locationId" value={locationId} />
        <div className="space-y-1">
          <Label htmlFor="pickup-code">{t.fulfilment.code}</Label>
          <Input
            id="pickup-code"
            name="code"
            autoComplete="off"
            autoFocus
            required
            className="font-mono text-xl tracking-widest"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pickup-ref">{t.fulfilment.ref}</Label>
          <Input id="pickup-ref" name="ref" defaultValue={defaultRef} autoComplete="off" />
        </div>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={pending}>
            {t.fulfilment.verify}
          </Button>
          {state && (
            <p
              role="status"
              data-testid="verify-status"
              className={`text-sm ${state.ok ? 'text-success' : 'text-danger'}`}
            >
              {state.message}
            </p>
          )}
        </div>
      </form>
      {match && (
        <div className="space-y-2 rounded-md border border-success p-3" data-testid="pickup-match">
          <p className="font-medium">
            {match.shipmentNo} · {format(t.fulfilment.pickupOrder, { orderNo: match.orderNo })}
          </p>
          <dl
            className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 rounded-md bg-ink-50 p-2 text-sm"
            data-testid="pickup-customer"
          >
            <dt className="text-ink-500">{t.fulfilment.pickupCustomer}</dt>
            <dd className="font-medium">{match.customerName ?? '—'}</dd>
            {match.customerPhone && (
              <>
                <dt className="text-ink-500">{t.fulfilment.pickupPhone}</dt>
                <dd>
                  <a className="underline" href={`tel:${match.customerPhone}`}>
                    {match.customerPhone}
                  </a>
                </dd>
              </>
            )}
            {match.customerEmail && (
              <>
                <dt className="text-ink-500">{t.fulfilment.pickupEmail}</dt>
                <dd className="break-all">{match.customerEmail}</dd>
              </>
            )}
          </dl>
          <ul className="text-sm">
            {match.items.map((i) => (
              <li key={i.name}>
                {i.name} × {i.quantity}
                {i.personalisation && (
                  <span className="ml-2 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">
                    {format(S.nameOnItem, { name: i.personalisation })}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="text-sm text-ink-700">{t.fulfilment.handoverHint}</p>
          <AdminForm action={handoverAction} submitLabel={t.fulfilment.handover}>
            <input type="hidden" name="shipmentId" value={match.shipmentId} />
            <input type="hidden" name="code" value={match.code} />
            {match.collectPaise > 0 && (
              <fieldset
                className="space-y-3 rounded-xl bg-warning/10 p-3 ring-1 ring-warning/40"
                data-testid="collect-payment"
              >
                <legend className="sr-only">{S.method}</legend>
                <p className="text-base font-semibold">
                  {format(S.collect, { amount: formatInr(match.collectPaise) })}
                </p>
                <div className="flex flex-wrap gap-4 text-sm">
                  {(['cash', 'upi'] as const).map((m) => (
                    <label key={m} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="paymentMethod"
                        value={m}
                        required
                        checked={method === m}
                        onChange={() => setMethod(m)}
                        className="accent-brand-700"
                      />
                      {S.methods[m]}
                    </label>
                  ))}
                </div>
                {method === 'upi' &&
                  (match.upiQr ? (
                    <div
                      className="flex flex-wrap items-center gap-4 rounded-xl bg-white p-3 ring-1 ring-ink-300/60"
                      data-testid="upi-qr"
                    >
                      <div
                        role="img"
                        aria-label={S.upiScan}
                        className="size-[200px] shrink-0"
                        // Server-built SVG from the qrcode package (no user text inside).
                        dangerouslySetInnerHTML={{ __html: match.upiQr }}
                      />
                      <div className="min-w-0 flex-1 space-y-1 text-sm">
                        <p className="font-semibold text-ink-900">{S.upiScan}</p>
                        <p className="font-display text-2xl font-extrabold">
                          {formatInr(match.collectPaise)}
                        </p>
                        <p className="text-ink-500">{S.upiCheck}</p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-ink-500" data-testid="upi-missing">
                      {S.upiMissing}
                    </p>
                  ))}
                <div className="space-y-1">
                  <Label htmlFor="pay-ref">{S.upiRef}</Label>
                  <Input id="pay-ref" name="paymentRef" autoComplete="off" maxLength={40} />
                </div>
              </fieldset>
            )}
          </AdminForm>
        </div>
      )}
    </div>
  );
}

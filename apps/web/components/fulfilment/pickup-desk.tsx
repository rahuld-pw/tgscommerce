'use client';

import { useActionState } from 'react';
import { Button, Input, Label } from '@gk/ui';
import { handoverAction, verifyPickupAction } from '@/app/actions/fulfilment';
import { AdminForm } from '@/components/admin/admin-form';
import { t } from '@/lib/i18n';

/**
 * Two steps: verify the code (no change), then confirm the handover (the code is checked again
 * and used up). A scanner that types "GKPICKUP:<shipment>:<code>" into the code box works too.
 */
export function PickupDesk({ locationId, defaultRef }: { locationId: string; defaultRef: string }) {
  const [state, action, pending] = useActionState(verifyPickupAction, null);
  const match = state?.ok ? state.match : undefined;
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
            {match.shipmentNo} · {match.customerName}
          </p>
          <ul className="text-sm">
            {match.items.map((i) => (
              <li key={i.name}>
                {i.name} × {i.quantity}
              </li>
            ))}
          </ul>
          <p className="text-sm text-ink-700">{t.fulfilment.handoverHint}</p>
          <AdminForm action={handoverAction} submitLabel={t.fulfilment.handover}>
            <input type="hidden" name="shipmentId" value={match.shipmentId} />
            <input type="hidden" name="code" value={match.code} />
          </AdminForm>
        </div>
      )}
    </div>
  );
}

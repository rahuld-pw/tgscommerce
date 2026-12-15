import type { ShipmentDetailView } from '@gk/core';
import { Badge, Card } from '@gk/ui';
import {
  decideReturnAction,
  receiveReturnAction,
  returnPickedUpAction,
} from '@/app/actions/fulfilment';
import { AdminForm } from '@/components/admin/admin-form';
import { Field } from '@/components/admin/fields';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';

type R = ShipmentDetailView['returns'][number];
type Source = keyof typeof t.orders.returnSources;
type Status = keyof typeof t.orders.returnStatus;

/** A return with the next step for store staff (approve/reject, collected, receive). */
export function ReturnCard({ r, canAct }: { r: R; canAct: boolean }) {
  return (
    <Card className="space-y-2 text-sm" data-testid="return-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-medium">
          {r.returnNo} · {t.orders.returnSources[r.source as Source] ?? r.source}
        </p>
        <Badge>{t.orders.returnStatus[r.status as Status] ?? r.status}</Badge>
      </div>
      <ul className="space-y-0.5">
        {r.items.map((i) => (
          <li key={i.returnItemId}>
            {i.name} × {i.quantity}
            {i.reason
              ? ` — ${t.orders.returnReasons[i.reason as keyof typeof t.orders.returnReasons] ?? i.reason}`
              : ''}
            {i.condition
              ? ` (${t.fulfilment.conditions[i.condition as 'damaged' | 'resellable'] ?? i.condition})`
              : ''}
          </li>
        ))}
      </ul>
      {r.refundPaise > 0 && <p>{formatInr(r.refundPaise)}</p>}
      {canAct && r.status === 'requested' && (
        <AdminForm
          action={decideReturnAction}
          className="space-y-2"
          submitLabel={t.fulfilment.approve}
          submitName="decision"
          submitValue="approve"
        >
          <input type="hidden" name="returnId" value={r.id} />
          <Field name="note" id={`note-${r.id}`} label={t.fulfilment.decisionNote} />
          <button
            type="submit"
            name="decision"
            value="reject"
            className="text-sm text-danger underline"
          >
            {t.fulfilment.reject}
          </button>
        </AdminForm>
      )}
      {canAct && r.status === 'approved' && r.source === 'customer' && (
        <AdminForm
          action={returnPickedUpAction}
          submitLabel={t.fulfilment.pickedUp}
          variant="secondary"
        >
          <input type="hidden" name="returnId" value={r.id} />
        </AdminForm>
      )}
      {canAct && (r.status === 'approved' || r.status === 'picked_up') && (
        <AdminForm
          action={receiveReturnAction}
          className="space-y-2"
          submitLabel={t.fulfilment.receive}
        >
          <input type="hidden" name="returnId" value={r.id} />
          {r.items.map((i) => (
            <label key={i.returnItemId} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="returnItemId" value={i.returnItemId} />
              <span className="min-w-40">
                {i.name} × {i.quantity}
              </span>
              <select
                name={`condition.${i.returnItemId}`}
                aria-label={t.fulfilment.condition}
                className="rounded border border-ink-300 px-2 py-1"
                defaultValue="resellable"
              >
                <option value="resellable">{t.fulfilment.conditions.resellable}</option>
                <option value="damaged">{t.fulfilment.conditions.damaged}</option>
              </select>
            </label>
          ))}
        </AdminForm>
      )}
    </Card>
  );
}

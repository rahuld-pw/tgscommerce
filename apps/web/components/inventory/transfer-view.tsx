import type { transferDetail } from '@gk/core';
import { Card, CardTitle, Input } from '@gk/ui';
import {
  approveTransferAction,
  cancelTransferAction,
  dispatchTransferAction,
  receiveTransferAction,
} from '@/app/actions/inventory';
import { AdminForm } from '@/components/admin/admin-form';
import { Field } from '@/components/admin/fields';
import { t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { StatusBadge } from './status-badge';

type Detail = Awaited<ReturnType<typeof transferDetail>>;

const num = 'h-9 w-24 text-right tabular-nums';

/** Transfer header, lines and whichever next step the viewer is allowed to take. */
export function TransferView({ detail }: { detail: Detail }) {
  const { transfer: x, items, can } = detail;
  const hidden = <input type="hidden" name="transferId" value={x.id} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{x.transferNo}</h1>
        <StatusBadge status={x.status} />
      </div>
      <Card>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-ink-500">{t.inventory.from}</dt>
            <dd className="font-medium">
              {x.fromCode} · {x.fromName}
            </dd>
          </div>
          <div>
            <dt className="text-ink-500">{t.inventory.to}</dt>
            <dd className="font-medium">
              {x.toCode} · {x.toName}
            </dd>
          </div>
          <div>
            <dt className="text-ink-500">{t.inventory.requested}</dt>
            <dd>
              {dateTime(x.createdAt)}
              {x.requestedByName ? ` · ${x.requestedByName}` : ''}
            </dd>
          </div>
          {x.approvedByName && (
            <div>
              <dt className="text-ink-500">{t.inventory.status.approved}</dt>
              <dd>{x.approvedByName}</dd>
            </div>
          )}
          {x.dispatchedAt && (
            <div>
              <dt className="text-ink-500">{t.inventory.dispatched}</dt>
              <dd>{dateTime(x.dispatchedAt)}</dd>
            </div>
          )}
          {x.receivedAt && (
            <div>
              <dt className="text-ink-500">{t.inventory.received}</dt>
              <dd>{dateTime(x.receivedAt)}</dd>
            </div>
          )}
          {x.notes && (
            <div className="sm:col-span-2">
              <dt className="text-ink-500">{t.inventory.notes}</dt>
              <dd className="whitespace-pre-line">{x.notes}</dd>
            </div>
          )}
        </dl>
      </Card>

      <Card>
        {can.dispatch ? (
          <AdminForm action={dispatchTransferAction} submitLabel={t.inventory.dispatch}>
            {hidden}
            <CardTitle>{t.inventory.dispatch}</CardTitle>
            <table className="w-full text-sm">
              <thead className="text-left text-ink-500">
                <tr>
                  <th className="py-1">{t.inventory.item}</th>
                  <th className="text-right">{t.inventory.requested}</th>
                  <th className="text-right">{t.inventory.dispatched}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id} className="border-t border-ink-100">
                    <td className="py-1">
                      <span className="font-medium">{i.skuCode}</span> {i.title}
                    </td>
                    <td className="text-right tabular-nums">{i.qtyRequested}</td>
                    <td className="py-1 text-right">
                      <Input
                        type="number"
                        min={0}
                        max={i.qtyRequested}
                        name={`qty:${i.id}`}
                        defaultValue={i.qtyRequested}
                        aria-label={`${t.inventory.dispatched} ${i.skuCode}`}
                        className={`${num} ml-auto`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </AdminForm>
        ) : can.receive ? (
          <AdminForm action={receiveTransferAction} submitLabel={t.inventory.receiveTransfer}>
            {hidden}
            <CardTitle>{t.inventory.receiveTransfer}</CardTitle>
            <table className="w-full text-sm">
              <thead className="text-left text-ink-500">
                <tr>
                  <th className="py-1">{t.inventory.item}</th>
                  <th className="text-right">{t.inventory.dispatched}</th>
                  <th className="text-right">{t.inventory.receivedQty}</th>
                  <th className="pl-3">{t.inventory.discrepancy}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id} className="border-t border-ink-100">
                    <td className="py-1">
                      <span className="font-medium">{i.skuCode}</span> {i.title}
                    </td>
                    <td className="text-right tabular-nums">{i.qtyDispatched ?? 0}</td>
                    <td className="py-1 text-right">
                      <Input
                        type="number"
                        min={0}
                        name={`qty:${i.id}`}
                        defaultValue={i.qtyDispatched ?? 0}
                        aria-label={`${t.inventory.receivedQty} ${i.skuCode}`}
                        className={`${num} ml-auto`}
                      />
                    </td>
                    <td className="py-1 pl-3">
                      <Input
                        name={`note:${i.id}`}
                        aria-label={`${t.inventory.discrepancy} ${i.skuCode}`}
                        className="h-9"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </AdminForm>
        ) : (
          <table className="w-full text-sm" data-testid="transfer-lines">
            <thead className="text-left text-ink-500">
              <tr>
                <th className="py-1">{t.inventory.item}</th>
                <th className="text-right">{t.inventory.requested}</th>
                <th className="text-right">{t.inventory.dispatched}</th>
                <th className="text-right">{t.inventory.receivedQty}</th>
                <th className="pl-3">{t.inventory.notes}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className="border-t border-ink-100">
                  <td className="py-1">
                    <span className="font-medium">{i.skuCode}</span> {i.title}
                  </td>
                  <td className="text-right tabular-nums">{i.qtyRequested}</td>
                  <td className="text-right tabular-nums">{i.qtyDispatched ?? '–'}</td>
                  <td
                    className={`text-right tabular-nums ${i.qtyReceived != null && i.qtyReceived !== i.qtyDispatched ? 'font-semibold text-danger' : ''}`}
                  >
                    {i.qtyReceived ?? '–'}
                  </td>
                  <td className="pl-3 text-ink-700">{i.discrepancyNote ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {(can.approve || can.cancel) && (
        <div className="grid gap-4 md:grid-cols-2">
          {can.approve && (
            <Card>
              <AdminForm action={approveTransferAction} submitLabel={t.inventory.approve}>
                {hidden}
                <p className="text-sm text-ink-700">
                  Approving holds the stock at {x.fromCode} until it is dispatched.
                </p>
              </AdminForm>
            </Card>
          )}
          {can.cancel && (
            <Card>
              <AdminForm
                action={cancelTransferAction}
                submitLabel={t.inventory.cancel}
                variant="danger"
              >
                {hidden}
                <Field name="reason" label={t.inventory.reason} required />
              </AdminForm>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

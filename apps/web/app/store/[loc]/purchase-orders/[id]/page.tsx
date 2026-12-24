import Link from 'next/link';
import { purchaseOrderDetail } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { closePoAction, receivePoAction, sendPoAction } from '@/app/actions/trade';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid } from '@/components/admin/fields';
import { PO_TONE } from '@/components/inventory/po-table';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { orNotFound, pageStore } from '@/server/admin-page';

const P = t.purchaseOrders;

/** One purchase order: send it, book what arrives, close it (D-178). */
export default async function PurchaseOrderPage({
  params,
}: PageProps<'/store/[loc]/purchase-orders/[id]'>) {
  const { loc, id } = await params;
  const { ctx } = await pageStore();
  const po = await orNotFound(purchaseOrderDetail(ctx, id));
  const base = `/store/${loc}/purchase-orders`;
  const open = po.status === 'sent' || po.status === 'partly_received';
  const mail = po.supplierEmail
    ? `mailto:${po.supplierEmail}?subject=${encodeURIComponent(
        format(P.emailSubject, { no: po.poNo, store: po.location.name }),
      )}&body=${encodeURIComponent(format(P.emailBody, { no: po.poNo, store: po.location.name }))}`
    : null;
  return (
    <div className="space-y-6" data-testid="po-detail">
      <Link href={base as never} className="text-sm text-brand-700 hover:underline">
        ← {P.back}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{po.poNo}</h1>
        <Badge tone={PO_TONE[po.status]} data-testid="po-status">
          {P.statuses[po.status]}
        </Badge>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardTitle className="mb-2">{P.supplier}</CardTitle>
          <p className="font-medium">{po.supplierName}</p>
          {po.supplierPhone && <p className="text-sm text-ink-600">{po.supplierPhone}</p>}
          {po.supplierEmail && <p className="text-sm text-ink-600">{po.supplierEmail}</p>}
          {po.supplierGstin && <p className="text-sm text-ink-600">GSTIN {po.supplierGstin}</p>}
        </Card>
        <Card>
          <CardTitle className="mb-2">{P.deliverTo}</CardTitle>
          <p className="font-medium">{po.location.name}</p>
          <p className="text-sm text-ink-600">
            {po.location.address}, {po.location.city} {po.location.pincode}
          </p>
          <p className="mt-2 text-xs text-ink-500">
            {format(P.createdBy, { name: po.createdByName ?? '—', date: dateTime(po.createdAt) })}
            {po.sentAt && (
              <>
                <br />
                {format(P.sentBy, { name: po.sentByName ?? '—', date: dateTime(po.sentAt) })}
              </>
            )}
            {po.expectedOn && (
              <>
                <br />
                {P.expected}: {po.expectedOn}
              </>
            )}
          </p>
        </Card>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <a
          href={`${base}/${po.id}/pdf`}
          className="font-medium text-brand-700 hover:underline"
          data-no-guard
        >
          {P.pdf}
        </a>
        {mail && (
          <a href={mail} className="font-medium text-brand-700 hover:underline" data-no-guard>
            {P.emailSupplier}
          </a>
        )}
      </div>

      <Card>
        <CardTitle className="mb-3">{P.item}</CardTitle>
        <AdminForm action={receivePoAction.bind(null, loc, po.id)} submitLabel={P.receive}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-ink-500">
                  <th className="py-1">{P.item}</th>
                  <th className="text-right">{P.qty}</th>
                  <th className="text-right">{P.received}</th>
                  <th className="text-right">{P.unitCost}</th>
                  {open && po.canManage && <th className="text-right">{P.arrived}</th>}
                </tr>
              </thead>
              <tbody>
                {po.items.map((i) => (
                  <tr key={i.id} className="border-t border-ink-100" data-testid="po-item">
                    <td className="py-2">
                      <span className="font-medium">{i.title}</span>
                      <span className="block text-xs text-ink-500">{i.skuCode}</span>
                    </td>
                    <td className="text-right">{i.quantity}</td>
                    <td className="text-right">{i.receivedQty}</td>
                    <td className="text-right">{formatInr(i.unitCostPaise)}</td>
                    {open && po.canManage && (
                      <td className="text-right">
                        <input
                          type="number"
                          name={`got:${i.id}`}
                          min={0}
                          max={Math.max(i.quantity - i.receivedQty, 0)}
                          defaultValue={Math.max(i.quantity - i.receivedQty, 0)}
                          aria-label={`${P.arrived} ${i.skuCode}`}
                          className="w-20 rounded-lg border border-ink-200 px-2 py-1 text-right"
                        />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-right text-sm font-semibold">
            {P.total}: {formatInr(po.totalPaise)}
          </p>
          {open && po.canManage ? (
            <>
              <p className="text-sm text-ink-500">{P.receiveHint}</p>
              <Grid>
                <Field name="invoiceNo" label={P.invoiceNo} />
                <Field name="invoiceDate" type="date" label={P.invoiceDate} />
              </Grid>
            </>
          ) : null}
        </AdminForm>
      </Card>

      {po.canManage && po.status === 'draft' && (
        <Card>
          <CardTitle className="mb-2">{P.send}</CardTitle>
          <p className="mb-3 text-sm text-ink-500">{P.sendHint}</p>
          <AdminForm action={sendPoAction.bind(null, loc, po.id)} submitLabel={P.send}>
            <Field name="expectedOn" type="date" label={P.expectedOn} />
          </AdminForm>
        </Card>
      )}

      {po.receipts.length > 0 && (
        <Card>
          <CardTitle className="mb-2">{P.receipts}</CardTitle>
          <ul className="space-y-1 text-sm">
            {po.receipts.map((r) => (
              <li key={r.id}>
                {format(P.receiptLine, {
                  date: dateTime(r.createdAt),
                  units: r.units,
                  invoice: r.invoiceNo ? ` (${r.invoiceNo})` : '',
                  name: r.receivedByName ?? '—',
                })}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {po.canManage && (po.status === 'draft' || open) && (
        <Card>
          <CardTitle className="mb-2">{P.close}</CardTitle>
          <p className="mb-3 text-sm text-ink-500">{P.closeHint}</p>
          <AdminForm
            action={closePoAction.bind(null, loc, po.id)}
            submitLabel={P.close}
            variant="danger"
          />
        </Card>
      )}
    </div>
  );
}

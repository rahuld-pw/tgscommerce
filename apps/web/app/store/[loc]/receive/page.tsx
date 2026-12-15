import { canAtLocation, listReceipts } from '@gk/core';
import { Card, Label } from '@gk/ui';
import { receiveAction } from '@/app/actions/inventory';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid } from '@/components/admin/fields';
import { t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { pageStore } from '@/server/admin-page';

export default async function ReceivePage({ params }: PageProps<'/store/[loc]/receive'>) {
  const { loc } = await params;
  const { ctx } = await pageStore();
  const receipts = await listReceipts(ctx, loc);
  const manager = canAtLocation(ctx.actor, loc, 'manager');
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t.inventory.receive}</h1>
      {manager ? (
        <Card>
          <AdminForm action={receiveAction} resetOnSuccess submitLabel={t.inventory.receive}>
            <input type="hidden" name="locationId" value={loc} />
            <Grid>
              <Field name="supplierName" label={t.inventory.supplier} required />
              <Field name="invoiceNo" label={t.inventory.invoiceNo} />
              <Field name="invoiceDate" label={t.inventory.invoiceDate} type="date" />
              <Field name="notes" label={t.inventory.notes} />
            </Grid>
            <div className="space-y-1">
              <Label htmlFor="f-lines">{t.inventory.receiveLines}</Label>
              <textarea
                id="f-lines"
                name="lines"
                required
                rows={6}
                placeholder={'NOTEBOOK-RULED-172, 100, 42.50\nPENCILS-HB, 50, 30'}
                className="w-full rounded-md border border-ink-300 p-2 font-mono text-sm"
              />
            </div>
          </AdminForm>
        </Card>
      ) : (
        <p className="text-sm text-ink-500">{t.inventory.managerOnly}</p>
      )}
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t.inventory.recentReceipts}</h2>
        {!receipts.length ? (
          <p className="text-sm text-ink-500">{t.inventory.noRows}</p>
        ) : (
          <table className="w-full text-sm" data-testid="receipts-table">
            <thead className="text-left text-ink-500">
              <tr>
                <th className="py-1">{t.inventory.when}</th>
                <th>{t.inventory.supplier}</th>
                <th>{t.inventory.invoiceNo}</th>
                <th className="text-right">{t.inventory.units}</th>
                <th className="pl-3">{t.inventory.by}</th>
              </tr>
            </thead>
            <tbody>
              {receipts.map((r) => (
                <tr key={r.id} className="border-t border-ink-100">
                  <td className="py-1">{dateTime(r.createdAt)}</td>
                  <td>{r.supplierName}</td>
                  <td>{r.invoiceNo ?? ''}</td>
                  <td className="text-right tabular-nums">
                    {r.units} ({r.lines})
                  </td>
                  <td className="pl-3 text-ink-500">{r.receivedByName ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

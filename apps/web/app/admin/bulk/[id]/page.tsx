import Link from 'next/link';
import { adminBulkQuote, institutionAccount, inventoryLocations } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import {
  bulkPaymentAction,
  declineBulkAction,
  quoteBulkAction,
  saveAccountAction,
} from '@/app/actions/bulk';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Grid, rupees, Select } from '@/components/admin/fields';
import { BULK_TONE, BulkLines } from '@/components/bulk/bulk-lines';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { orNotFound, pageAdmin } from '@/server/admin-page';
import { db } from '@/server/db';

const B = t.bulk;
const inDays = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** Price a bulk request, decline it, record payments and set the credit account (D-180). */
export default async function AdminBulkQuotePage({ params }: PageProps<'/admin/bulk/[id]'>) {
  const { id } = await params;
  const { ctx } = await pageAdmin();
  const q = await orNotFound(adminBulkQuote(ctx, id));
  const [stores, account] = await Promise.all([
    inventoryLocations(ctx),
    institutionAccount(db(), q.userId),
  ]);
  const editable = q.status === 'requested' || q.status === 'quoted' || q.status === 'expired';
  const due = q.orderId && q.totals ? q.totals.totalPaise - q.paidPaise : 0;
  return (
    <div className="space-y-6" data-testid="admin-bulk-detail">
      <Link href="/admin/bulk" className="text-sm text-brand-700 hover:underline">
        ← {B.adminTitle}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{q.quoteNo}</h1>
        <Badge tone={BULK_TONE[q.status]} data-testid="bulk-status">
          {B.statuses[q.status]}
        </Badge>
      </div>
      <Card>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-ink-500">{B.institutionCol}</dt>
            <dd className="font-medium">
              {q.institutionName}
              {q.gstin && <span className="block text-xs">GSTIN {q.gstin}</span>}
            </dd>
          </div>
          <div>
            <dt className="text-ink-500">{B.contact}</dt>
            <dd>{[q.contactName, q.phone, q.email].filter(Boolean).join(' · ')}</dd>
          </div>
          <div>
            <dt className="text-ink-500">{B.created}</dt>
            <dd>{dateTime(q.createdAt)}</dd>
          </div>
          {q.neededBy && (
            <div>
              <dt className="text-ink-500">{B.neededBy}</dt>
              <dd>{q.neededBy}</dd>
            </div>
          )}
        </dl>
        {q.message && <p className="mt-3 rounded-xl bg-ink-100/50 p-3 text-sm">{q.message}</p>}
      </Card>

      {editable ? (
        <Card>
          <CardTitle className="mb-3">{B.sendQuote}</CardTitle>
          <AdminForm action={quoteBulkAction.bind(null, q.id)} submitLabel={B.sendQuote}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-ink-500">
                    <th className="py-1">{B.item}</th>
                    <th className="text-right">{B.free}</th>
                    <th className="text-right">{B.shelf}</th>
                    <th className="text-right">{B.qty}</th>
                    <th className="text-right">{B.price}</th>
                  </tr>
                </thead>
                <tbody>
                  {q.lines.map((l) => (
                    <tr
                      key={l.id}
                      className="border-t border-ink-100"
                      data-testid="bulk-price-line"
                    >
                      <td className="py-2">
                        <span className="font-medium">{l.productName}</span>
                        <span className="block text-xs text-ink-500">
                          {l.title} · {l.skuCode}
                        </span>
                      </td>
                      <td className="text-right">{l.free ?? '—'}</td>
                      <td className="text-right">{formatInr(l.shelfPricePaise)}</td>
                      <td className="text-right">
                        <input
                          type="number"
                          name={`qty:${l.id}`}
                          min={1}
                          max={10000}
                          defaultValue={l.quantity}
                          aria-label={`${B.qty} ${l.skuCode}`}
                          className="w-20 rounded-lg border border-ink-200 px-2 py-1 text-right"
                        />
                      </td>
                      <td className="text-right">
                        <input
                          type="text"
                          inputMode="decimal"
                          name={`price:${l.id}`}
                          defaultValue={rupees(l.unitPricePaise ?? l.shelfPricePaise)}
                          aria-label={`${B.price} ${l.skuCode}`}
                          className="w-24 rounded-lg border border-ink-200 px-2 py-1 text-right"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Grid>
              <Select
                name="locationId"
                label={B.supplyFrom}
                defaultValue={q.locationId}
                options={stores.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` }))}
              />
              <Field
                name="validUntil"
                type="date"
                label={B.validUntilField}
                defaultValue={q.validUntil ?? inDays(14)}
                required
              />
            </Grid>
            <Check
              name="onAccount"
              label={B.onAccount}
              hint={B.onAccountHint}
              defaultChecked={q.onAccount}
            />
            <Field name="adminNote" label={B.adminNote} defaultValue={q.adminNote} />
          </AdminForm>
        </Card>
      ) : (
        <Card>
          <BulkLines q={q} />
          {q.orderNo && (
            <p className="mt-3 text-sm">
              <Link
                href={`/admin/orders?q=${q.orderNo}` as never}
                className="font-medium text-brand-700 hover:underline"
              >
                {format(B.orderLink, { no: q.orderNo })}
              </Link>
              {q.dueOn &&
                due > 0 &&
                ` · ${format(B.due, { amount: formatInr(due), date: q.dueOn })}`}
              {q.paidPaise > 0 && ` · ${format(B.paid, { amount: formatInr(q.paidPaise) })}`}
            </p>
          )}
        </Card>
      )}

      {q.orderId && q.onAccount && due > 0 && (
        <Card>
          <CardTitle className="mb-3">{B.payment}</CardTitle>
          <AdminForm action={bulkPaymentAction.bind(null, q.id)} submitLabel={B.payment}>
            <Grid>
              <Field name="amount" label={B.amount} defaultValue={rupees(due)} required />
              <Select
                name="method"
                label={B.method}
                options={(['bank_transfer', 'cheque', 'upi'] as const).map((m) => ({
                  value: m,
                  label: B.methods[m],
                }))}
              />
              <Field name="reference" label={B.reference} required />
            </Grid>
          </AdminForm>
        </Card>
      )}

      <Card>
        <CardTitle className="mb-2">{B.accounts}</CardTitle>
        {account && (
          <p className="mb-3 text-sm text-ink-600">
            {B.outstanding}: {formatInr(account.outstandingPaise)} · {B.availableCredit}:{' '}
            {formatInr(account.availablePaise)}
          </p>
        )}
        <AdminForm action={saveAccountAction} submitLabel={B.saveAccount}>
          <input type="hidden" name="userId" value={q.userId} />
          <Grid>
            <Field
              name="accountName"
              label={B.accountName}
              defaultValue={account?.name ?? q.institutionName}
              required
            />
            <Field name="accountGstin" label={B.gstin} defaultValue={account?.gstin ?? q.gstin} />
            <Field
              name="creditLimit"
              label={B.creditLimit}
              defaultValue={rupees(account?.creditLimitPaise ?? 0)}
              required
            />
            <Field
              name="creditDays"
              type="number"
              label={B.creditDays}
              defaultValue={account?.creditDays ?? 30}
              required
            />
          </Grid>
          <Field
            name="billingAddress"
            label={B.billingAddress}
            defaultValue={account?.billingAddress}
          />
        </AdminForm>
      </Card>

      {editable && (
        <Card>
          <CardTitle className="mb-3">{B.decline}</CardTitle>
          <AdminForm
            action={declineBulkAction.bind(null, q.id)}
            submitLabel={B.decline}
            variant="danger"
          >
            <Field name="declineNote" label={B.declineNote} />
          </AdminForm>
        </Card>
      )}
    </div>
  );
}

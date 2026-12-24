import Link from 'next/link';
import { canAtLocation, listPurchaseOrders, poSuggestions } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { createPoAction } from '@/app/actions/trade';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid } from '@/components/admin/fields';
import { PoTable } from '@/components/inventory/po-table';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

const P = t.purchaseOrders;
const rupeesText = (p: number) => (p / 100).toFixed(2);

/** Purchase orders of one store: suggestions to order, then the orders themselves (D-178). */
export default async function StorePurchaseOrdersPage({
  params,
  searchParams,
}: PageProps<'/store/[loc]/purchase-orders'>) {
  const { loc } = await params;
  const sp = await searchParams;
  const all = sp.show === 'all';
  const { ctx } = await pageStore();
  const manager = canAtLocation(ctx.actor, loc, 'manager');
  const [suggestions, orders] = await Promise.all([
    manager ? poSuggestions(ctx, loc) : Promise.resolve([]),
    listPurchaseOrders(ctx, { locationId: loc, status: all ? undefined : 'open' }),
  ]);
  return (
    <div className="space-y-6" data-testid="store-pos">
      <div>
        <h1 className="text-2xl font-semibold">{P.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{P.intro}</p>
      </div>

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{P.list}</CardTitle>
          <div className="flex gap-3 text-sm">
            <Link
              href={`/store/${loc}/purchase-orders`}
              className={all ? 'text-ink-500' : 'font-semibold text-brand-700'}
            >
              {P.filterOpen}
            </Link>
            <Link
              href={`/store/${loc}/purchase-orders?show=all`}
              className={all ? 'font-semibold text-brand-700' : 'text-ink-500'}
            >
              {P.filterAll}
            </Link>
          </div>
        </div>
        <PoTable rows={orders} hrefBase={`/store/${loc}/purchase-orders`} />
      </Card>

      {manager ? (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">{P.suggestions}</h2>
          {!suggestions.length && <p className="text-sm text-ink-500">{P.suggestionsNone}</p>}
          {suggestions.map((g) => (
            <Card key={g.brandId ?? 'none'} data-testid="po-suggestion">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <CardTitle>{g.brandName ?? P.noBrand}</CardTitle>
                <span className="text-sm text-ink-500">
                  {formatInr(g.totalPaise)}
                  {g.leadTimeDays ? ` · ${format(P.leadTime, { n: g.leadTimeDays })}` : ''}
                </span>
              </div>
              <AdminForm action={createPoAction.bind(null, loc)} submitLabel={P.create}>
                <input type="hidden" name="brandId" value={g.brandId ?? ''} />
                {!g.supplierName && <p className="text-sm text-amber-700">{P.supplierUnknown}</p>}
                <Grid>
                  <Field
                    id={`sn-${g.brandId ?? 'none'}`}
                    name="supplierName"
                    label={P.supplierName}
                    defaultValue={g.supplierName ?? g.brandName}
                    required
                  />
                  <Field
                    id={`se-${g.brandId ?? 'none'}`}
                    name="supplierEmail"
                    type="email"
                    label={P.supplierEmail}
                    defaultValue={g.supplierEmail}
                  />
                  <Field
                    id={`sp-${g.brandId ?? 'none'}`}
                    name="supplierPhone"
                    label={P.supplierPhone}
                    defaultValue={g.supplierPhone}
                  />
                  <Field
                    id={`sg-${g.brandId ?? 'none'}`}
                    name="supplierGstin"
                    label={P.supplierGstin}
                    defaultValue={g.supplierGstin}
                  />
                </Grid>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-ink-500">
                        <th className="py-1">{P.item}</th>
                        <th className="text-right">{P.available}</th>
                        <th className="text-right">{P.reorderAt}</th>
                        <th className="text-right">{P.owed}</th>
                        <th className="text-right">{P.onOrder}</th>
                        <th className="text-right">{P.qty}</th>
                        <th className="text-right">{P.unitCost}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.lines.map((l) => (
                        <tr key={l.skuId} className="border-t border-ink-100" data-testid="po-line">
                          <td className="py-2">
                            <span className="font-medium text-ink-900">{l.title}</span>
                            <span className="block text-xs text-ink-500">{l.skuCode}</span>
                          </td>
                          <td className="text-right">{l.available}</td>
                          <td className="text-right">{l.reorderLevel}</td>
                          <td className="text-right">
                            {l.backorderUnits ? (
                              <Badge tone="warning">{l.backorderUnits}</Badge>
                            ) : (
                              0
                            )}
                          </td>
                          <td className="text-right">{l.onOrder}</td>
                          <td className="text-right">
                            <input
                              type="number"
                              name={`qty:${l.skuId}`}
                              min={0}
                              max={100000}
                              defaultValue={l.suggestedQty}
                              aria-label={`${P.qty} ${l.skuCode}`}
                              className="w-20 rounded-lg border border-ink-200 px-2 py-1 text-right"
                            />
                          </td>
                          <td className="text-right">
                            <input
                              type="text"
                              inputMode="decimal"
                              name={`cost:${l.skuId}`}
                              defaultValue={rupeesText(l.unitCostPaise)}
                              aria-label={`${P.unitCost} ${l.skuCode}`}
                              className="w-24 rounded-lg border border-ink-200 px-2 py-1 text-right"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Field id={`n-${g.brandId ?? 'none'}`} name="notes" label={P.notes} />
              </AdminForm>
            </Card>
          ))}
        </section>
      ) : (
        <p className="text-sm text-ink-500">{P.managersOnly}</p>
      )}
    </div>
  );
}

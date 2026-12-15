import Link from 'next/link';
import type { Route } from 'next';
import { locationStock } from '@gk/core';
import { Badge, Button, Input } from '@gk/ui';
import { t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

export default async function StockPage({ params, searchParams }: PageProps<'/store/[loc]'>) {
  const { loc } = await params;
  const sp = await searchParams;
  const q = typeof sp.q === 'string' ? sp.q : '';
  const low = sp.low === '1';
  const page = Math.max(Number(sp.page) || 1, 1);
  const { ctx } = await pageStore();
  const data = await locationStock(ctx, loc, { q, low, page });
  const pages = Math.max(Math.ceil(data.total / data.pageSize), 1);
  const link = (p: number) => {
    const u = new URLSearchParams();
    if (q) u.set('q', q);
    if (low) u.set('low', '1');
    if (p > 1) u.set('page', String(p));
    const s = u.toString();
    return `/store/${loc}${s ? `?${s}` : ''}` as Route;
  };
  return (
    <div className="space-y-4">
      <form className="flex flex-wrap items-end gap-3" role="search">
        <div className="min-w-56 flex-1 space-y-1">
          <label htmlFor="stock-q" className="text-sm font-medium">
            {t.inventory.search}
          </label>
          <Input id="stock-q" name="q" defaultValue={q} />
        </div>
        <label className="flex h-10 items-center gap-2 text-sm">
          <input type="checkbox" name="low" value="1" defaultChecked={low} className="h-4 w-4" />
          {t.inventory.lowOnly}
        </label>
        <Button type="submit" variant="secondary">
          {t.catalog.applyFilters}
        </Button>
      </form>
      <p className="text-xs text-ink-500">{t.inventory.searchHint}</p>
      {!data.rows.length ? (
        <p className="text-sm text-ink-500">{t.inventory.noRows}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="stock-table">
            <thead className="text-left text-ink-500">
              <tr>
                <th className="py-1 pr-3">{t.inventory.skuCode}</th>
                <th className="pr-3">{t.inventory.item}</th>
                <th className="pr-3 text-right">{t.inventory.onHand}</th>
                <th className="pr-3 text-right">{t.inventory.reserved}</th>
                <th className="pr-3 text-right">{t.inventory.available}</th>
                <th className="pr-3 text-right">{t.inventory.inTransit}</th>
                <th className="text-right">{t.inventory.reorderLevel}</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.skuId} className="border-t border-ink-100" data-testid="stock-row">
                  <td className="py-1 pr-3">
                    <Link
                      href={`/store/${loc}/sku/${r.skuId}` as Route}
                      className="font-medium text-brand-700 hover:underline"
                    >
                      {r.skuCode}
                    </Link>
                  </td>
                  <td className="pr-3">
                    {r.productName}
                    {r.title && r.title !== r.productName ? ` – ${r.title}` : ''}{' '}
                    {r.low && <Badge tone="warning">{t.inventory.lowStock}</Badge>}
                  </td>
                  <td className="pr-3 text-right tabular-nums">{r.onHand}</td>
                  <td className="pr-3 text-right tabular-nums">{r.reserved}</td>
                  <td className="pr-3 text-right font-medium tabular-nums">{r.available}</td>
                  <td className="pr-3 text-right tabular-nums">{r.inTransitIn || ''}</td>
                  <td className="text-right tabular-nums">{r.reorderLevel || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav className="flex items-center gap-3 text-sm" aria-label="Pages">
          {page > 1 && <Link href={link(page - 1)}>← {page - 1}</Link>}
          <span>
            {page} / {pages}
          </span>
          {page < pages && <Link href={link(page + 1)}>{page + 1} →</Link>}
        </nav>
      )}
    </div>
  );
}

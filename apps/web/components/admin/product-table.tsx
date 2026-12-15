import Link from 'next/link';
import type { Route } from 'next';
import type { AdminProductRow } from '@gk/core';
import { Badge, buttonVariants, Input } from '@gk/ui';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';

export function ProductTable({
  title,
  newHref,
  base,
  rows,
  total,
  page,
  pageSize,
  q,
}: {
  title: string;
  newHref: string;
  base: string;
  rows: AdminProductRow[];
  total: number;
  page: number;
  pageSize: number;
  q?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <Link href={newHref as Route} className={buttonVariants({ size: 'sm' })}>
          {t.admin.new}
        </Link>
        <form className="ml-auto flex gap-2" method="get">
          <Input
            name="q"
            defaultValue={q}
            placeholder="Name, slug or SKU code"
            aria-label="Search"
            className="w-64"
          />
        </form>
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-ink-500">
          <tr>
            <th className="py-1">{t.admin.name}</th>
            <th>{t.admin.category}</th>
            <th>{t.admin.status}</th>
            <th>SKUs</th>
            <th>From</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-ink-100">
              <td className="py-1">
                <Link href={`${base}/${r.id}` as Route} className="text-brand-700 hover:underline">
                  {r.name}
                </Link>
                <span className="ml-2 text-xs text-ink-500">{r.slug}</span>
              </td>
              <td>{r.category}</td>
              <td>
                <Badge
                  tone={
                    r.status === 'active' ? 'success' : r.status === 'draft' ? 'warning' : 'neutral'
                  }
                >
                  {r.status}
                </Badge>
              </td>
              <td>{r.sku_count}</td>
              <td>{r.min_price != null ? formatInr(r.min_price) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-sm text-ink-500">
        {total} total · page {page} of {pages}
        {page < pages && (
          <Link
            href={`${base}?page=${page + 1}${q ? `&q=${encodeURIComponent(q)}` : ''}` as Route}
            className="ml-3 text-brand-700 hover:underline"
          >
            {t.catalog.next}
          </Link>
        )}
      </p>
    </div>
  );
}

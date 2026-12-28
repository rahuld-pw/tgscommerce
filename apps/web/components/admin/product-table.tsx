import Link from 'next/link';
import type { Route } from 'next';
import type { AdminProductRow } from '@gk/core';
import { Badge, buttonVariants } from '@gk/ui';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import type { FormState } from '@/server/admin-action';
import { storage } from '@/server/services';
import { placeholderEmoji } from '../catalog/product-card';
import { PlusIcon, SearchIcon } from '../icons';
import { BulkDelete, RowCheck } from './bulk-delete';

type BulkAction = (prev: FormState, fd: FormData) => Promise<FormState>;

/** Rows per page the admin can pick (`?size=`). */
export const PAGE_SIZES = [20, 50, 100] as const;

const STATUS_TONE = { active: 'success', draft: 'warning', archived: 'neutral' } as const;

/** Product and kit lists in admin: search, thumbnail, status and starting price. */
export function ProductTable({
  title,
  newHref,
  base,
  rows,
  total,
  page,
  pageSize,
  q,
  bulkDelete,
}: {
  title: string;
  newHref: string;
  base: string;
  rows: AdminProductRow[];
  total: number;
  page: number;
  pageSize: number;
  q?: string;
  /** Super admins: tick rows and delete them in one go (D-195). */
  bulkDelete?: BulkAction;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const s = storage();
  const pageHref = (n: number, size = pageSize) =>
    `${base}?page=${n}&size=${size}${q ? `&q=${encodeURIComponent(q)}` : ''}` as Route;
  // Page numbers around the current one, with the first and last always shown.
  const numbers = [...new Set([1, page - 1, page, page + 1, pages])]
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b);
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);
  const table = (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="product-table">
        <thead className="text-left">
          <tr>
            {bulkDelete && <th className="w-8" aria-hidden="true" />}
            <th>{t.admin.name}</th>
            <th className="hidden md:table-cell">{t.admin.category}</th>
            <th>{t.admin.status}</th>
            <th className="hidden text-right sm:table-cell">{t.panel.table.skus}</th>
            <th className="text-right">{t.panel.table.from}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              {bulkDelete && (
                <td>
                  <RowCheck id={r.id} label={format(t.admin.bulkDelete.row, { name: r.name })} />
                </td>
              )}
              <td>
                <div className="flex items-center gap-3">
                  <span className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-gradient-to-br from-brand-50 to-accent-50 text-lg">
                    {r.image_key ? (
                      // eslint-disable-next-line @next/next/no-img-element -- 40px admin thumbnail
                      <img
                        src={s.publicUrl(r.image_key)}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    ) : (
                      <span aria-hidden="true">
                        {placeholderEmoji({
                          type: r.type,
                          categoryName: r.category,
                          name: r.name,
                        })}
                      </span>
                    )}
                  </span>
                  <span className="min-w-0">
                    <Link href={`${base}/${r.id}` as Route}>{r.name}</Link>
                    <span className="block truncate text-xs text-ink-500">
                      {r.slug}
                      <span className="md:hidden"> · {r.category}</span>
                    </span>
                  </span>
                </div>
              </td>
              <td className="hidden md:table-cell">
                <span className="inline-flex rounded-md bg-ink-100 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-ink-700">
                  {r.category}
                </span>
              </td>
              <td>
                <Badge tone={STATUS_TONE[r.status]}>{t.panel.table.status[r.status]}</Badge>
              </td>
              <td className="hidden text-right sm:table-cell">{r.sku_count}</td>
              <td className="text-right font-semibold">
                {r.min_price != null ? formatInr(r.min_price) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  const empty = (
    <div className="rounded-2xl border border-dashed border-ink-300 bg-white p-10 text-center text-sm text-ink-500">
      <p>{t.panel.table.noResults}</p>
      {q && (
        <Link href={base as Route} className="mt-2 inline-block font-medium text-brand-700">
          {t.panel.table.clear}
        </Link>
      )}
    </div>
  );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1>{title}</h1>
        <span className="rounded-full bg-ink-100 px-2.5 py-0.5 text-sm font-semibold text-ink-700 tabular-nums">
          {total}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <form method="get" className="relative" role="search">
            <input type="hidden" name="size" value={pageSize} />
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-500"
            />
            <input
              name="q"
              defaultValue={q}
              placeholder={t.panel.table.searchProducts}
              aria-label={t.panel.table.search}
              className="h-10 w-72 max-w-full rounded-full border border-ink-300 bg-white pr-4 pl-9 text-sm shadow-sm transition-colors placeholder:text-ink-500 focus:border-brand-500 focus:ring-4 focus:ring-brand-100 focus:outline-none"
            />
          </form>
          <Link href={newHref as Route} className={buttonVariants({ size: 'sm' })}>
            <PlusIcon className="size-4" aria-hidden="true" />
            {t.admin.new}
          </Link>
        </div>
      </div>

      {bulkDelete ? (
        // Stays mounted when the last rows go, so the result message is still shown.
        <BulkDelete action={bulkDelete} labels={t.admin.bulkDelete}>
          {rows.length === 0 ? empty : table}
        </BulkDelete>
      ) : rows.length === 0 ? (
        empty
      ) : (
        table
      )}

      {total > 0 && (
        <nav
          className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-500"
          aria-label={title}
        >
          <span className="tabular-nums">
            {format(t.panel.table.showing, { from: first, to: last, total })}
          </span>
          <span className="flex flex-wrap items-center gap-1.5" data-testid="pager">
            <span className="mr-1">{t.panel.table.perPage}</span>
            {PAGE_SIZES.map((n) => (
              <Link
                key={n}
                href={pageHref(1, n)}
                aria-current={n === pageSize ? 'true' : undefined}
                className={buttonVariants({
                  variant: n === pageSize ? 'primary' : 'ghost',
                  size: 'sm',
                })}
              >
                {n}
              </Link>
            ))}
          </span>
          {pages > 1 && (
            <span className="flex flex-wrap items-center gap-1.5">
              {page > 1 ? (
                <Link
                  href={pageHref(page - 1)}
                  className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                >
                  {t.panel.table.previous}
                </Link>
              ) : null}
              {numbers.map((n, i) => (
                <span key={n} className="flex items-center gap-1.5">
                  {i > 0 && n - numbers[i - 1]! > 1 && <span aria-hidden="true">…</span>}
                  <Link
                    href={pageHref(n)}
                    aria-current={n === page ? 'page' : undefined}
                    aria-label={format(t.panel.table.pageN, { n })}
                    className={buttonVariants({
                      variant: n === page ? 'primary' : 'secondary',
                      size: 'sm',
                    })}
                  >
                    {n}
                  </Link>
                </span>
              ))}
              {page < pages ? (
                <Link
                  href={pageHref(page + 1)}
                  className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                >
                  {t.panel.table.next}
                </Link>
              ) : null}
            </span>
          )}
        </nav>
      )}
    </div>
  );
}

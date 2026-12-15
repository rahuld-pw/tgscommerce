import Link from 'next/link';
import type { Route } from 'next';
import { STORE_FILTERS, type StoreFilter } from '@/lib/fulfilment-format';
import { t } from '@/lib/i18n';

/** Status tabs + search box for an order queue (plain links / GET form; works without JS). */
export function QueueFilters({
  basePath,
  status,
  q,
}: {
  basePath: string;
  status: StoreFilter;
  q: string;
}) {
  return (
    <div className="space-y-2">
      <nav className="flex flex-wrap gap-1" aria-label={t.fulfilment.queue}>
        {STORE_FILTERS.map((f) => (
          <Link
            key={f}
            href={`${basePath}?status=${f}` as Route}
            aria-current={f === status ? 'page' : undefined}
            className={`rounded-full border px-3 py-1 text-sm ${f === status ? 'border-brand-600 bg-brand-50 font-medium' : 'border-ink-300'}`}
          >
            {t.fulfilment.filters[f]}
          </Link>
        ))}
      </nav>
      <form method="get" className="flex gap-2">
        <input type="hidden" name="status" value="all" />
        <input
          name="q"
          defaultValue={q}
          placeholder={t.fulfilment.search}
          aria-label={t.fulfilment.search}
          className="w-full max-w-xs rounded-md border border-ink-300 px-3 py-1.5 text-sm"
        />
      </form>
    </div>
  );
}

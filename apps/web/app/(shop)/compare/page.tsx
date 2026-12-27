import type { Metadata } from 'next';
import Link from 'next/link';
import type { Route } from 'next';
import { DomainError, getProductDetail, type ProductDetail } from '@gk/core';
import { gradeLabel } from '@gk/validators';
import { placeholderEmoji, productHref } from '@/components/catalog/product-card';
import { ProductImage } from '@/components/catalog/product-image';
import { CompareIcon } from '@/components/icons';
import { Stars } from '@/components/reviews/stars';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';
import { classesReady } from '@/server/classes';
import { db } from '@/server/db';
import { storage } from '@/server/services';

export const dynamic = 'force-dynamic';

const C = t.discover.compare;

export const metadata: Metadata = { title: C.title, robots: { index: false } };

const shelf = (p: ProductDetail) =>
  Math.min(...p.skus.map((s) => s.offer?.pricePaise ?? s.pricePaise));

/** Side-by-side comparison of up to three products, today's prices from the server (D-187). */
export default async function ComparePage({ searchParams }: PageProps<'/compare'>) {
  await classesReady();
  const raw = (await searchParams).p;
  const slugs = (typeof raw === 'string' ? raw.split(',') : [])
    .map((s) => s.trim())
    .filter((s) => /^[a-z0-9-]{1,120}$/.test(s))
    .slice(0, 3);
  const products = (
    await Promise.all(
      slugs.map((slug) =>
        getProductDetail(db(), slug).catch((e: unknown) => {
          if (e instanceof DomainError && e.status === 404) return null;
          throw e;
        }),
      ),
    )
  ).filter((p): p is ProductDetail => !!p && p.skus.length > 0);
  const s = storage();
  const best = products.length > 1 ? Math.min(...products.map(shelf)) : null;
  const term = (p: ProductDetail, kind: string) =>
    p.terms
      .filter((x) => x.kind === kind)
      .map((x) => x.name)
      .join(', ') || null;
  const rows: Array<[string, (p: ProductDetail) => React.ReactNode]> = [
    [
      C.price,
      (p) => (
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-lg font-extrabold text-ink-900">{formatInr(shelf(p))}</span>
          {best === shelf(p) && (
            <span className="rounded-full bg-success px-2 py-0.5 text-[11px] font-bold text-white">
              {C.best}
            </span>
          )}
        </span>
      ),
    ],
    [C.mrp, (p) => formatInr(Math.max(...p.skus.map((x) => x.mrpPaise)))],
    [
      C.rating,
      (p) =>
        p.rating?.count ? (
          <span className="inline-flex items-center gap-1.5">
            <Stars value={p.rating.average} />
            <span className="text-sm text-ink-500">
              {p.rating.average.toFixed(1)} ({p.rating.count})
            </span>
          </span>
        ) : (
          <span className="text-ink-500">{C.noRating}</span>
        ),
    ],
    [C.category, (p) => p.category.name],
    [C.brand, (p) => p.brandInfo?.name ?? p.brand],
    [C.board, (p) => term(p, 'board') ?? p.board],
    [C.subject, (p) => term(p, 'subject') ?? p.subject],
    [C.medium, (p) => term(p, 'medium') ?? p.language],
    [C.publisher, (p) => term(p, 'publisher')],
    [C.author, (p) => p.author],
    [C.isbn, (p) => p.isbn],
    [C.edition, (p) => p.edition],
    [C.classes, (p) => p.grades.map(gradeLabel).join(', ') || null],
    [C.schools, (p) => p.schools.map((x) => x.name).join(', ') || null],
    [C.options, (p) => (p.skus.length > 1 ? p.skus.map((x) => x.title).join(' · ') : null)],
  ];
  // Hide rows where no product has a value.
  const shown = rows.filter(([, get]) => products.some((p) => get(p) != null && get(p) !== ''));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-3xl font-extrabold text-ink-900">
          <CompareIcon className="size-7 text-accent-600" />
          {C.title}
        </h1>
        <p className="mt-1 text-ink-500">{C.intro}</p>
      </div>
      {products.length === 0 ? (
        <p className="rounded-2xl bg-white p-6 text-ink-700 ring-1 ring-ink-300/50">{C.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-3xl bg-white shadow-[var(--shadow-card)] ring-1 ring-ink-300/50">
          <table className="w-full min-w-[40rem] table-fixed text-sm" data-testid="compare-table">
            <thead>
              <tr>
                <th className="w-36 p-4" />
                {products.map((p) => (
                  <th key={p.id} scope="col" className="p-4 text-left align-top font-normal">
                    <Link href={productHref(p)} className="group block space-y-2">
                      <span className="relative grid aspect-square place-items-center overflow-hidden rounded-2xl bg-gradient-to-br from-accent-50 via-white to-brand-100 text-6xl">
                        {p.images[0] ? (
                          <ProductImage src={s.publicUrl(p.images[0].key)} alt="" sizes="240px" />
                        ) : (
                          <span aria-hidden className="transition-transform group-hover:scale-110">
                            {placeholderEmoji({
                              type: p.type,
                              name: p.name,
                              categoryName: p.category.name,
                            })}
                          </span>
                        )}
                      </span>
                      <span className="block font-semibold text-ink-900 group-hover:text-brand-700">
                        {p.name}
                      </span>
                    </Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map(([label, get], i) => (
                <tr key={label} className={i % 2 ? '' : 'bg-canvas'}>
                  <th
                    scope="row"
                    className="p-3 pl-4 text-left text-xs font-bold tracking-wide text-ink-500 uppercase"
                  >
                    {label}
                  </th>
                  {products.map((p) => (
                    <td key={p.id} className="p-3 text-ink-900">
                      {get(p) ?? <span className="text-ink-300">—</span>}
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <td />
                {products.map((p) => (
                  <td key={p.id} className="p-3 pb-4">
                    <Link
                      href={productHref(p) as Route}
                      className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-brand-600 text-sm font-bold text-white hover:bg-brand-700"
                    >
                      {C.view}
                    </Link>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

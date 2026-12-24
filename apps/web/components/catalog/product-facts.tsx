import Link from 'next/link';
import type { Route } from 'next';
import type { ProductDetail } from '@gk/core';
import { type CatalogTermKind, gradeLabel } from '@gk/validators';
import { t } from '@/lib/i18n';
import { withParams } from '@/lib/search-params';
import { storage } from '@/server/services';

/**
 * The "Details" list on product and kit pages: brand, book details, class and the board /
 * stream / subject / medium / publisher / section tags (each links to a filtered search).
 */
export function ProductFacts({
  product,
  extra = [],
}: {
  product: ProductDetail;
  /** Rows added after the standard ones, e.g. a kit's school. */
  extra?: [string, React.ReactNode][];
}) {
  const termRow = (kind: CatalogTermKind): [string, React.ReactNode] => {
    const terms = product.terms.filter((x) => x.kind === kind);
    return [
      t.catalog.termKinds[kind],
      terms.length ? (
        <span className="flex flex-wrap gap-x-2">
          {terms.map((x, i) => (
            <span key={x.slug}>
              <Link
                href={withParams('/search', { [kind]: x.slug }) as Route}
                className="text-brand-700 hover:underline"
              >
                {x.name}
              </Link>
              {i < terms.length - 1 ? ',' : ''}
            </span>
          ))}
        </span>
      ) : null,
    ];
  };
  // Products saved before tags existed (D-123) still show their free text.
  const hasTags = product.terms.length > 0;
  const b = product.brandInfo;
  // The brand links to its products, with its logo; maker details as the law asks (D-177).
  const brandRow: React.ReactNode = b ? (
    <Link
      href={withParams('/search', { brand: b.slug, mode: 'any' }) as Route}
      className="inline-flex items-center gap-2 text-brand-700 hover:underline"
      data-testid="product-brand"
    >
      {b.logoKey && (
        // eslint-disable-next-line @next/next/no-img-element -- small logo; next/image adds nothing here
        <img
          src={storage().publicUrl(b.logoKey)}
          alt=""
          width={24}
          height={24}
          className="size-6 rounded bg-white object-contain"
        />
      )}
      {b.name}
    </Link>
  ) : (
    product.brand
  );
  const maker = b?.manufacturerName
    ? [b.manufacturerName, b.manufacturerAddress].filter(Boolean).join(', ')
    : null;
  const rows: [string, React.ReactNode][] = [
    [t.catalog.brand, brandRow],
    [t.catalog.author, product.author],
    termRow('publisher'),
    [t.catalog.edition, product.edition],
    [t.catalog.isbn, product.isbn],
    hasTags ? termRow('board') : [t.catalog.board, product.board],
    termRow('stream'),
    hasTags ? termRow('subject') : [t.catalog.subject, product.subject],
    hasTags ? termRow('medium') : [t.catalog.language, product.language],
    [t.catalog.classes, product.grades.length ? product.grades.map(gradeLabel).join(', ') : null],
    termRow('section'),
    [t.brands.madeBy, maker],
    [t.brands.origin, b?.countryOfOrigin ?? null],
    ...extra,
  ];
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== '');
  if (!shown.length) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" data-testid="product-facts">
      {shown.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-500">{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

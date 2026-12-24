import type { Schemas } from './api';
import { t } from './i18n';
import { gradeLabel } from './logic';

type Kind = Schemas['CatalogTermRef']['kind'];

/**
 * Label/value rows for a product's Details card: brand, book details, class and the board /
 * stream / subject / medium / publisher / section tags (D-123). Products without tags fall back
 * to their board / subject / language text.
 */
export function factRows(p: Schemas['ProductDetail']): [string, string][] {
  const names = (kind: Kind) =>
    p.terms
      .filter((x) => x.kind === kind)
      .map((x) => x.name)
      .join(', ') || null;
  const tagged = p.terms.length > 0;
  const rows: [string, string | null][] = [
    [t.catalog.brand, p.brandInfo?.name ?? p.brand],
    [t.catalog.author, p.author],
    [t.catalog.termKinds.publisher, names('publisher')],
    [t.catalog.edition, p.edition],
    [t.catalog.isbn, p.isbn],
    [t.catalog.termKinds.board, tagged ? names('board') : p.board],
    [t.catalog.termKinds.stream, names('stream')],
    [t.catalog.termKinds.subject, tagged ? names('subject') : p.subject],
    [
      tagged ? t.catalog.termKinds.medium : t.catalog.language,
      tagged ? names('medium') : p.language,
    ],
    [t.catalog.classes, p.grades.length ? p.grades.map(gradeLabel).join(', ') : null],
    [t.catalog.termKinds.section, names('section')],
    // Maker details (D-177), as on the web product page.
    [
      t.brands.madeBy,
      [p.brandInfo?.manufacturerName, p.brandInfo?.manufacturerAddress]
        .filter(Boolean)
        .join(', ') || null,
    ],
    [t.brands.origin, p.brandInfo?.countryOfOrigin ?? null],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}

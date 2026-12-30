import { type Executor, schema, sql, type Tx } from '@gk/db';
import {
  CATALOG_TERM_KINDS,
  type CatalogTermInput,
  catalogTermInputSchema,
  type CatalogTermKind,
  slugify,
} from '@gk/validators';
import { invalidateCatalogMeta } from '../availability';
import { invalid, notFound } from '../errors';
import { uuidArray } from '../sql';
import { type AdminContext, adminTx, type Audit } from '../admin/tx';

/**
 * Catalogue lists (D-123): boards, streams, subjects, mediums, publishers and class sections.
 * Admins keep the lists; products and kits are tagged with them; listings filter by them.
 */

export interface CatalogTerm {
  id: string;
  kind: CatalogTermKind;
  name: string;
  slug: string;
  sort: number;
  active: boolean;
}

export interface TermFacet {
  kind: CatalogTermKind;
  terms: { name: string; slug: string; count: number }[];
}

export const KIND_ORDER = sql.raw(
  `array_position(array[${CATALOG_TERM_KINDS.map((k) => `'${k}'`).join(',')}]::text[], t.kind)`,
);

/** Every term (admin), or only active ones, in filter order. */
export async function listTerms(
  db: Executor,
  opts: { includeInactive?: boolean; kind?: CatalogTermKind } = {},
): Promise<CatalogTerm[]> {
  const where = [sql`true`];
  if (!opts.includeInactive) where.push(sql`t.active`);
  if (opts.kind) where.push(sql`t.kind = ${opts.kind}`);
  return (await db.execute(sql`
    select t.id, t.kind, t.name, t.slug, t.sort, t.active from catalog_terms t
    where ${sql.join(where, sql` and `)}
    order by ${KIND_ORDER}, t.sort, t.name`)) as unknown as CatalogTerm[];
}

/** Active terms that at least one active product carries, grouped by kind, for listing filters. */
export async function termFacets(db: Executor): Promise<TermFacet[]> {
  const rows = (await db.execute(sql`
    select t.kind, t.name, t.slug, count(distinct p.id)::int as count
    from catalog_terms t
    join product_terms pt on pt.term_id = t.id
    join products p on p.id = pt.product_id and p.status = 'active' and not p.kit_only
    where t.active
    group by t.id, t.kind, t.name, t.slug, t.sort
    order by ${KIND_ORDER}, t.sort, t.name`)) as unknown as {
    kind: CatalogTermKind;
    name: string;
    slug: string;
    count: number;
  }[];
  const out: TermFacet[] = [];
  for (const r of rows) {
    let f = out.find((x) => x.kind === r.kind);
    if (!f) out.push((f = { kind: r.kind, terms: [] }));
    f.terms.push({ name: r.name, slug: r.slug, count: r.count });
  }
  return out;
}

/** Terms a product carries, in filter order. */
export async function productTermsOf(
  db: Executor,
  productId: string,
): Promise<{ id: string; kind: CatalogTermKind; name: string; slug: string }[]> {
  return (await db.execute(sql`
    select t.id, t.kind, t.name, t.slug from product_terms pt join catalog_terms t on t.id = pt.term_id
    where pt.product_id = ${productId} and t.active
    order by ${KIND_ORDER}, t.sort, t.name`)) as unknown as {
    id: string;
    kind: CatalogTermKind;
    name: string;
    slug: string;
  }[];
}

export async function saveTerm(ctx: AdminContext, raw: CatalogTermInput) {
  const input = catalogTermInputSchema.parse(raw);
  const { id, ...values } = input;
  const row = await adminTx(ctx, 'catalog.write', async (tx, audit) => {
    if (!id) {
      const [row] = await tx.insert(schema.catalogTerms).values(values).returning();
      await audit({
        action: 'term.create',
        entityType: 'catalog_term',
        entityId: row!.id,
        after: row,
      });
      return row!;
    }
    const [before] = await tx
      .select()
      .from(schema.catalogTerms)
      .where(sql`${schema.catalogTerms.id} = ${id}`)
      .for('update');
    if (!before) throw notFound('list entry');
    if (before.kind !== values.kind) throw invalid('an entry cannot move to another list');
    const [row] = await tx
      .update(schema.catalogTerms)
      .set({ ...values, updatedAt: new Date() })
      .where(sql`${schema.catalogTerms.id} = ${id}`)
      .returning();
    await audit({
      action: 'term.update',
      entityType: 'catalog_term',
      entityId: id,
      before,
      after: row,
    });
    // Names show on products as board / subject / language text: keep that text in step.
    if (before.name !== row!.name || before.active !== row!.active) {
      const products = await tx
        .select({ id: schema.productTerms.productId })
        .from(schema.productTerms)
        .where(sql`${schema.productTerms.termId} = ${id}`);
      for (const p of products) await refreshTermText(tx, p.id);
    }
    return row!;
  });
  invalidateCatalogMeta();
  return row;
}

/** Delete a list entry; products lose that tag. */
export async function deleteTerm(ctx: AdminContext, id: string) {
  await adminTx(ctx, 'catalog.write', async (tx, audit) => {
    const products = await tx
      .select({ id: schema.productTerms.productId })
      .from(schema.productTerms)
      .where(sql`${schema.productTerms.termId} = ${id}`);
    const [row] = await tx
      .delete(schema.catalogTerms)
      .where(sql`${schema.catalogTerms.id} = ${id}`)
      .returning();
    if (!row) throw notFound('list entry');
    for (const p of products) await refreshTermText(tx, p.id);
    await audit({
      action: 'term.delete',
      entityType: 'catalog_term',
      entityId: id,
      before: { ...row, products: products.length },
    });
  });
  invalidateCatalogMeta();
}

/** The free-text columns that mirror tags (shown on product pages, searched, exported to CSV). */
const TEXT_KIND = { board: 'board', subject: 'subject', language: 'medium' } as const;

/** Re-derive a product's board / subject / language text from its active tags. */
async function refreshTermText(tx: Tx, productId: string) {
  const rows = (await tx.execute(sql`
    select t.kind, string_agg(t.name, ', ' order by t.sort, t.name) as names
    from product_terms pt join catalog_terms t on t.id = pt.term_id
    where pt.product_id = ${productId} and t.active and t.kind in ('board', 'subject', 'medium')
    group by t.kind`)) as unknown as { kind: CatalogTermKind; names: string }[];
  const by = new Map(rows.map((r) => [r.kind, r.names]));
  await tx
    .update(schema.products)
    .set({
      board: by.get(TEXT_KIND.board) ?? null,
      subject: by.get(TEXT_KIND.subject) ?? null,
      language: by.get(TEXT_KIND.language) ?? null,
    })
    .where(sql`${schema.products.id} = ${productId}`);
}

/** Replace a product's tags with these terms and re-derive its board / subject / language text. */
export async function replaceProductTerms(
  tx: Tx,
  productId: string,
  termIds: readonly string[],
): Promise<string[]> {
  const ids = [...new Set(termIds)];
  if (ids.length) {
    const found = await tx
      .select({ id: schema.catalogTerms.id })
      .from(schema.catalogTerms)
      .where(sql`${schema.catalogTerms.id} = any(${uuidArray(ids)})`);
    if (found.length !== ids.length) throw invalid('unknown list entry');
  }
  await tx.delete(schema.productTerms).where(sql`${schema.productTerms.productId} = ${productId}`);
  if (ids.length)
    await tx.insert(schema.productTerms).values(ids.map((termId) => ({ productId, termId })));
  await refreshTermText(tx, productId);
  return ids;
}

/**
 * CSV import path: match board / subject / language text (comma-separated) to terms, adding any
 * that are missing, and tag the product with them. Other kinds of tags are left alone.
 */
export async function syncTextTerms(
  tx: Tx,
  audit: Audit,
  productId: string,
  text: { board?: string | null; subject?: string | null; language?: string | null },
) {
  for (const [field, kind] of Object.entries(TEXT_KIND) as [
    keyof typeof TEXT_KIND,
    CatalogTermKind,
  ][]) {
    const value = text[field];
    if (value === undefined) continue;
    const names = [
      ...new Set(
        (value ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ];
    await tx.execute(sql`
      delete from product_terms pt using catalog_terms t
      where pt.term_id = t.id and pt.product_id = ${productId} and t.kind = ${kind}`);
    for (const name of names) {
      const slug = slugify(name);
      if (!slug) continue;
      let [term] = await tx
        .select({ id: schema.catalogTerms.id })
        .from(schema.catalogTerms)
        .where(
          sql`${schema.catalogTerms.kind} = ${kind} and ${schema.catalogTerms.slug} = ${slug}`,
        );
      if (!term) {
        [term] = await tx
          .insert(schema.catalogTerms)
          .values({ kind, name, slug })
          .returning({ id: schema.catalogTerms.id });
        await audit({
          action: 'term.create',
          entityType: 'catalog_term',
          entityId: term!.id,
          after: { kind, name, slug, via: 'csv' },
        });
      }
      await tx
        .insert(schema.productTerms)
        .values({ productId, termId: term!.id })
        .onConflictDoNothing();
    }
  }
  await refreshTermText(tx, productId);
}

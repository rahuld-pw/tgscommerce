import { type Executor, schema, sql } from '@gk/db';
import { uuidArray } from '../sql';
import { type KitPrice, priceKit } from '@gk/pricing';
import {
  type AvailabilityBadge,
  type AvailabilityResult,
  badgeFor,
  resolveAvailability,
  serviceableSkus,
} from '../availability';
import { notFound } from '../errors';
import { type SearchNote, type SearchProvider, smartSearch } from './search';
import { brandById, type BrandPublic } from './brands';
import { type OfferBadge, offerPrices, toBadge } from '../pricing/quote';
import type { CatalogTermKind } from '@gk/validators';
import { productTermsOf } from './terms';

// ---------------------------------------------------------------- categories

export interface CategoryNode {
  id: string;
  name: string;
  slug: string;
  path: string;
  parentId: string | null;
  children: CategoryNode[];
}

export async function listCategoryTree(db: Executor): Promise<CategoryNode[]> {
  const rows = await db
    .select({
      id: schema.categories.id,
      name: schema.categories.name,
      slug: schema.categories.slug,
      path: schema.categories.path,
      parentId: schema.categories.parentId,
    })
    .from(schema.categories)
    .where(sql`${schema.categories.active}`)
    .orderBy(schema.categories.sort, schema.categories.name);
  const nodes = new Map(rows.map((r) => [r.id, { ...r, children: [] as CategoryNode[] }]));
  const roots: CategoryNode[] = [];
  for (const n of nodes.values()) {
    const parent = n.parentId ? nodes.get(n.parentId) : undefined;
    if (parent) parent.children.push(n);
    else roots.push(n);
  }
  return roots;
}

export async function getCategoryBySlug(db: Executor, slug: string) {
  const rows = await db
    .select()
    .from(schema.categories)
    .where(sql`${schema.categories.slug} = ${slug} and ${schema.categories.active}`)
    .limit(1);
  return rows[0] ?? null;
}

// ---------------------------------------------------------------- listing

export type SortKey = 'relevance' | 'price_asc' | 'price_desc' | 'name' | 'newest' | 'rating';

export interface ListFilters {
  q?: string;
  /** Only these products, in this order (sponsored placements). */
  ids?: string[];
  categorySlug?: string;
  schoolSlug?: string;
  grade?: number;
  /** Catalogue list filters (D-123): slug per kind; a product must carry every one given. */
  terms?: Partial<Record<CatalogTermKind, string>>;
  minPricePaise?: number;
  maxPricePaise?: number;
  mode?: 'pickup' | 'delivery';
  type?: 'standard' | 'kit';
  /** Own-brand products only (D-130). */
  ownBrand?: boolean;
  /** One brand, by slug (D-177). */
  brand?: string;
  sort?: SortKey;
  page?: number;
  pageSize?: number;
}

export interface ProductCard {
  id: string;
  slug: string;
  name: string;
  type: 'standard' | 'kit';
  categoryName: string;
  imageKey: string | null;
  /** Cheapest (serviceable, when a pincode is set) SKU's prices. */
  pricePaise: number;
  mrpPaise: number;
  variantCount: number;
  /** The one SKU of a product without variants, for "Add" straight from a listing; else null. */
  quickAddSkuId: string | null;
  /** Own brand / private label (D-130). */
  ownBrand: boolean;
  badge: AvailabilityBadge | null;
  /** Live offer on that SKU (price after offer, label, end for a countdown). */
  offer: OfferBadge | null;
}

export interface ListResult {
  items: ProductCard[];
  total: number;
  page: number;
  pageSize: number;
  /** True when results were limited to what can reach the pincode. */
  locationFiltered: boolean;
  /** How a search was read (D-176): typo fixes, a class, close matches. */
  searchNote?: SearchNote | null;
}

interface ListOptions {
  pincode?: string | null;
  search?: SearchProvider;
  now?: Date;
}

/**
 * Catalogue listing and search. With a pincode, only products with at least one SKU that can be
 * picked up or delivered there are returned (SPEC §4), and each card gets an availability badge.
 */
export async function listProducts(
  db: Executor,
  filters: ListFilters,
  opts: ListOptions = {},
): Promise<ListResult> {
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(60, Math.max(1, Math.floor(filters.pageSize ?? 24)));
  // D-204: kit-only products never list on their own (cards, search, sponsored, add-ons …).
  const conditions = [sql`p.status = 'active'`, sql`not p.kit_only`];

  let rankedIds: string[] | null = null;
  let searchNote: SearchNote | null = null;
  if (filters.q?.trim()) {
    let hits;
    if (opts.search) hits = await opts.search.search(db, filters.q);
    else ({ hits, note: searchNote } = await smartSearch(db, filters.q));
    rankedIds = hits.map((h) => h.productId);
    if (rankedIds.length === 0)
      return { items: [], total: 0, page, pageSize, locationFiltered: !!opts.pincode, searchNote };
    conditions.push(sql`p.id = any(${uuidArray(rankedIds)})`);
  }
  if (filters.ids) {
    if (filters.ids.length === 0)
      return { items: [], total: 0, page, pageSize, locationFiltered: !!opts.pincode };
    conditions.push(sql`p.id = any(${uuidArray(filters.ids)})`);
    rankedIds ??= filters.ids;
  }
  if (filters.categorySlug) {
    conditions.push(sql`exists (select 1 from categories c, categories root
      where c.id = p.category_id and root.slug = ${filters.categorySlug}
        and (c.path = root.path or c.path like root.path || '/%'))`);
  }
  if (filters.schoolSlug) {
    conditions.push(sql`exists (select 1 from product_schools ps join schools s on s.id = ps.school_id
      where ps.product_id = p.id and s.slug = ${filters.schoolSlug})`);
  }
  if (filters.grade !== undefined) {
    conditions.push(
      sql`exists (select 1 from product_grades pg where pg.product_id = p.id and pg.grade = ${filters.grade})`,
    );
  }
  for (const [kind, slug] of Object.entries(filters.terms ?? {})) {
    if (!slug) continue;
    conditions.push(sql`exists (select 1 from product_terms pt join catalog_terms t on t.id = pt.term_id
      where pt.product_id = p.id and t.active and t.kind = ${kind} and t.slug = ${slug})`);
  }
  if (filters.type) conditions.push(sql`p.type = ${filters.type}`);
  if (filters.ownBrand) conditions.push(sql`p.private_label`);
  if (filters.brand)
    conditions.push(
      sql`p.brand_id = (select b.id from brands b where b.slug = ${filters.brand} and b.active)`,
    );

  // Which SKUs count: all active ones, or only those serviceable at the pincode (and mode).
  let skuFilter = sql`s.active`;
  const locationFiltered = !!opts.pincode;
  if (opts.pincode) {
    const serviceable = await serviceableSkus(db, opts.pincode, { now: opts.now });
    const ids = [...serviceable.entries()]
      .filter(([, m]) =>
        filters.mode === 'pickup' ? m.pickup : filters.mode === 'delivery' ? m.delivery : true,
      )
      .map(([id]) => id);
    if (ids.length === 0)
      return { items: [], total: 0, page, pageSize, locationFiltered, searchNote };
    skuFilter = sql`s.active and s.id = any(${uuidArray(ids)})`;
  }

  const priceConds = [sql`true`];
  if (filters.minPricePaise !== undefined)
    priceConds.push(sql`m.price_paise >= ${filters.minPricePaise}`);
  if (filters.maxPricePaise !== undefined)
    priceConds.push(sql`m.price_paise <= ${filters.maxPricePaise}`);

  const sort = filters.sort ?? (rankedIds ? 'relevance' : 'name');
  const orderBy =
    sort === 'relevance' && rankedIds
      ? sql`array_position(${uuidArray(rankedIds)}, p.id)`
      : sort === 'price_asc'
        ? sql`m.price_paise asc, p.name asc`
        : sort === 'price_desc'
          ? sql`m.price_paise desc, p.name asc`
          : sort === 'newest'
            ? sql`p.created_at desc`
            : sort === 'rating'
              ? sql`(case when p.rating_count > 0 then p.rating_sum::float / p.rating_count end) desc nulls last,
                    p.rating_count desc, p.name asc`
              : sql`p.name asc`;

  const where = sql.join(conditions, sql` and `);
  const base = sql`
    with m as (
      select s.product_id, min(s.price_paise)::int as price_paise,
        (array_agg(s.mrp_paise order by s.price_paise, s.sort))[1]::int as mrp_paise,
        count(*)::int as variant_count, array_agg(s.id::text order by s.price_paise, s.sort) as sku_ids
      from skus s where ${skuFilter} group by s.product_id
    )
    select p.id, p.slug, p.name, p.type, p.created_at, p.private_label, c.name as category_name,
      (select storage_key from product_images i where i.product_id = p.id order by i.sort limit 1) as image_key,
      m.price_paise, m.mrp_paise, m.variant_count, m.sku_ids,
      (select count(*) from skus a where a.product_id = p.id and a.active)::int as active_skus
    from products p
    join m on m.product_id = p.id
    join categories c on c.id = p.category_id
    where ${where} and ${sql.join(priceConds, sql` and `)}`;
  type Row = {
    id: string;
    slug: string;
    name: string;
    type: 'standard' | 'kit';
    category_name: string;
    image_key: string | null;
    price_paise: number;
    mrp_paise: number;
    variant_count: number;
    sku_ids: string[];
    active_skus: number;
    private_label: boolean;
  };
  const [rows, countRows] = await Promise.all([
    db.execute(
      sql`${base} order by ${orderBy} limit ${pageSize} offset ${(page - 1) * pageSize}`,
    ) as unknown as Promise<Row[]>,
    db.execute(sql`select count(*)::int as total from (${base}) x`) as unknown as Promise<
      { total: number }[]
    >,
  ]);
  const total = countRows[0]?.total ?? 0;

  // Badges for this page only (cached availability).
  let badges = new Map<string, AvailabilityBadge | null>();
  if (opts.pincode && rows.length) {
    const allSkuIds = rows.flatMap((r) => r.sku_ids);
    const availability = await resolveAvailability(
      db,
      allSkuIds.map((skuId) => ({ skuId })),
      opts.pincode,
      { now: opts.now },
    );
    const bySku = new Map(availability.items.map((i) => [i.skuId, i]));
    badges = new Map(
      rows.map((r) => [r.id, badgeFor(r.sku_ids.map((id) => bySku.get(id)!).filter(Boolean))]),
    );
  }

  const offers = await offerPrices(
    db,
    rows.map((r) => r.sku_ids[0]!),
    opts.now ?? new Date(),
  );

  return {
    items: rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      type: r.type,
      categoryName: r.category_name,
      imageKey: r.image_key,
      pricePaise: r.price_paise,
      mrpPaise: r.mrp_paise,
      variantCount: r.variant_count,
      quickAddSkuId: r.type === 'standard' && r.active_skus === 1 ? r.sku_ids[0]! : null,
      ownBrand: r.private_label,
      badge: badges.get(r.id) ?? null,
      offer: offers.has(r.sku_ids[0]!) ? toBadge(offers.get(r.sku_ids[0]!)!) : null,
    })),
    total,
    page,
    pageSize,
    locationFiltered,
    searchNote,
  };
}

// ---------------------------------------------------------------- product detail

export interface SkuView {
  id: string;
  skuCode: string;
  title: string;
  options: Record<string, string>;
  pricePaise: number;
  mrpPaise: number;
  offer: OfferBadge | null;
}

export interface ProductDetail {
  id: string;
  slug: string;
  name: string;
  type: 'standard' | 'kit';
  description: string;
  brand: string | null;
  /** The brand's page, logo and maker details (D-177), when it has an active brand. */
  brandInfo: BrandPublic | null;
  /** Approved reviews (D-182); null when there are none. */
  rating: { average: number; count: number } | null;
  board: string | null;
  subject: string | null;
  language: string | null;
  author: string | null;
  isbn: string | null;
  edition: string | null;
  /** Board, stream, subject, medium, publisher and section tags (D-123). */
  terms: { kind: CatalogTermKind; name: string; slug: string }[];
  category: { id: string; name: string; slug: string };
  images: { key: string; alt: string }[];
  skus: SkuView[];
  grades: number[];
  schools: { id: string; name: string; slug: string }[];
  /** Option axes for the variant picker, e.g. { size: ['22','24'] }. */
  optionAxes: Record<string, string[]>;
  /** D-204: sold only inside kits; the page lists `inKits` instead of a buy box. */
  kitOnly: boolean;
  /** Active kits holding this product (filled for kit-only products). */
  inKits: { name: string; slug: string }[];
}

export async function getProductDetail(
  db: Executor,
  slug: string,
  opts: { now?: Date } = {},
): Promise<ProductDetail> {
  const [p] = await db
    .select({
      product: schema.products,
      category: {
        id: schema.categories.id,
        name: schema.categories.name,
        slug: schema.categories.slug,
      },
    })
    .from(schema.products)
    .innerJoin(schema.categories, sql`${schema.categories.id} = ${schema.products.categoryId}`)
    .where(sql`${schema.products.slug} = ${slug} and ${schema.products.status} = 'active'`)
    .limit(1);
  if (!p) throw notFound('product');
  const pid = p.product.id;
  const [skus, images, grades, schools, terms, brandInfo] = await Promise.all([
    db
      .select()
      .from(schema.skus)
      .where(sql`${schema.skus.productId} = ${pid} and ${schema.skus.active}`)
      .orderBy(schema.skus.sort, schema.skus.title),
    db
      .select()
      .from(schema.productImages)
      .where(sql`${schema.productImages.productId} = ${pid}`)
      .orderBy(schema.productImages.sort),
    db
      .select({ grade: schema.productGrades.grade })
      .from(schema.productGrades)
      .where(sql`${schema.productGrades.productId} = ${pid}`)
      .orderBy(schema.productGrades.grade),
    db
      .select({ id: schema.schools.id, name: schema.schools.name, slug: schema.schools.slug })
      .from(schema.productSchools)
      .innerJoin(schema.schools, sql`${schema.schools.id} = ${schema.productSchools.schoolId}`)
      .where(sql`${schema.productSchools.productId} = ${pid} and ${schema.schools.active}`)
      .orderBy(schema.schools.name),
    productTermsOf(db, pid),
    p.product.brandId ? brandById(db, p.product.brandId) : Promise.resolve(null),
  ]);
  if (skus.length === 0) throw notFound('product');
  const kitOnly = p.product.type === 'standard' && p.product.kitOnly;
  const inKits = kitOnly ? await kitsHolding(db, pid) : [];
  const offers = await offerPrices(
    db,
    skus.map((s) => s.id),
    opts.now ?? new Date(),
  );

  const optionAxes: Record<string, string[]> = {};
  for (const s of skus) {
    for (const [k, v] of Object.entries(s.options)) {
      const list = (optionAxes[k] ??= []);
      if (!list.includes(v)) list.push(v);
    }
  }
  return {
    id: pid,
    slug: p.product.slug,
    name: p.product.name,
    type: p.product.type,
    description: p.product.description,
    brand: p.product.brand,
    brandInfo,
    rating:
      p.product.ratingCount > 0
        ? {
            average: Math.round((p.product.ratingSum / p.product.ratingCount) * 10) / 10,
            count: p.product.ratingCount,
          }
        : null,
    board: p.product.board,
    subject: p.product.subject,
    language: p.product.language,
    author: p.product.author,
    isbn: p.product.isbn,
    edition: p.product.edition,
    terms: terms.map(({ kind, name, slug }) => ({ kind, name, slug })),
    category: p.category,
    images: images.map((i) => ({ key: i.storageKey, alt: i.alt || p.product.name })),
    skus: skus.map((s) => ({
      id: s.id,
      skuCode: s.skuCode,
      title: s.title,
      options: s.options,
      pricePaise: s.pricePaise,
      mrpPaise: s.mrpPaise,
      offer: offers.has(s.id) ? toBadge(offers.get(s.id)!) : null,
    })),
    grades: grades.map((g) => g.grade),
    schools,
    optionAxes,
    kitOnly,
    inKits,
  };
}

/** Active kits with a component from this product, by name (D-204). */
async function kitsHolding(db: Executor, productId: string) {
  return (await db.execute(sql`
    select distinct kp.name, kp.slug
      from ${schema.kitComponents} kc
      join ${schema.skus} cs on cs.id = kc.component_sku_id and cs.product_id = ${productId}
      join ${schema.skus} ks on ks.id = kc.kit_sku_id and ks.active
      join ${schema.products} kp on kp.id = ks.product_id and kp.status = 'active'
     order by kp.name
     limit 24`)) as unknown as { name: string; slug: string }[];
}

// ---------------------------------------------------------------- kits

export interface KitComponentView {
  componentSkuId: string;
  productSlug: string;
  productName: string;
  skuTitle: string;
  quantity: number;
  optional: boolean;
  unitPricePaise: number;
  unitMrpPaise: number;
}

export interface KitDetail extends ProductDetail {
  kit: {
    skuId: string;
    stockMode: 'virtual' | 'preassembled' | 'packed';
    pricingMode: 'fixed' | 'components_minus_discount';
    school: { id: string; name: string; slug: string } | null;
    grade: number | null;
    academicYear: string | null;
    components: KitComponentView[];
    /** What a packed kit holds (it has no components). */
    contents: string[];
  };
}

export async function getKitDetail(
  db: Executor,
  slug: string,
  opts: { now?: Date } = {},
): Promise<KitDetail> {
  const product = await getProductDetail(db, slug, opts);
  if (product.type !== 'kit') throw notFound('kit');
  const skuId = product.skus[0]!.id;
  const [kit] = await db
    .select({
      kit: schema.kits,
      school: { id: schema.schools.id, name: schema.schools.name, slug: schema.schools.slug },
    })
    .from(schema.kits)
    .leftJoin(schema.schools, sql`${schema.schools.id} = ${schema.kits.schoolId}`)
    .where(sql`${schema.kits.skuId} = ${skuId}`)
    .limit(1);
  if (!kit) throw notFound('kit');
  const components = await db
    .select({
      componentSkuId: schema.kitComponents.componentSkuId,
      productSlug: schema.products.slug,
      productName: schema.products.name,
      skuTitle: schema.skus.title,
      quantity: schema.kitComponents.quantity,
      optional: schema.kitComponents.optional,
      unitPricePaise: schema.skus.pricePaise,
      unitMrpPaise: schema.skus.mrpPaise,
    })
    .from(schema.kitComponents)
    .innerJoin(schema.skus, sql`${schema.skus.id} = ${schema.kitComponents.componentSkuId}`)
    .innerJoin(schema.products, sql`${schema.products.id} = ${schema.skus.productId}`)
    .where(sql`${schema.kitComponents.kitSkuId} = ${skuId}`)
    .orderBy(schema.kitComponents.sort);
  return {
    ...product,
    kit: {
      skuId,
      stockMode: kit.kit.stockMode,
      pricingMode: kit.kit.pricingMode,
      school: kit.school?.id ? kit.school : null,
      grade: kit.kit.grade,
      academicYear: kit.kit.academicYear,
      components,
      contents: kit.kit.contents,
    },
  };
}

export interface KitQuote extends KitPrice {
  availability: AvailabilityResult | null;
  /** Live offer on the kit at this configuration's price. */
  offer: OfferBadge | null;
}

/** Server-side kit price (and availability) for a chosen set of optional components. */
export async function quoteKit(
  db: Executor,
  slug: string,
  deselectedComponentIds: string[],
  opts: { pincode?: string | null; now?: Date } = {},
): Promise<KitQuote> {
  const now = opts.now ?? new Date();
  const kit = await getKitDetail(db, slug, { now });
  const [kitRow] = await db
    .select()
    .from(schema.kits)
    .where(sql`${schema.kits.skuId} = ${kit.kit.skuId}`)
    .limit(1);
  const price = priceKit({
    pricingMode: kit.kit.pricingMode,
    fixedPricePaise: kit.skus[0]!.pricePaise,
    discount: kitRow?.kitDiscountType
      ? { type: kitRow.kitDiscountType, value: kitRow.kitDiscountValue! }
      : null,
    components: kit.kit.components,
    deselectedComponentIds,
  });
  const availability = opts.pincode
    ? await resolveAvailability(
        db,
        [{ skuId: kit.kit.skuId, deselectedComponentIds }],
        opts.pincode,
        { now: opts.now },
      )
    : null;
  const skuId = kit.kit.skuId;
  const offer = await offerPrices(
    db,
    [skuId],
    now,
    new Map([[skuId, { pricePaise: price.pricePaise, mrpPaise: price.mrpPaise }]]),
  );
  return { ...price, availability, offer: offer.has(skuId) ? toBadge(offer.get(skuId)!) : null };
}

// ---------------------------------------------------------------- schools

export interface SchoolSummary {
  id: string;
  name: string;
  slug: string;
  city: string;
  board: string | null;
}

export async function listSchools(db: Executor): Promise<SchoolSummary[]> {
  return db
    .select({
      id: schema.schools.id,
      name: schema.schools.name,
      slug: schema.schools.slug,
      city: schema.schools.city,
      board: schema.schools.board,
    })
    .from(schema.schools)
    .where(sql`${schema.schools.active}`)
    .orderBy(schema.schools.city, schema.schools.name);
}

export interface SchoolPage {
  school: SchoolSummary;
  grades: number[];
  grade: number | null;
  kits: ProductCard[];
  booklist: ProductCard[];
}

/** Shop by school and class: the recommended kit(s) and the booklist for a grade (SPEC §5). */
export async function getSchoolPage(
  db: Executor,
  slug: string,
  grade: number | null,
  opts: ListOptions = {},
): Promise<SchoolPage> {
  const [school] = await db
    .select({
      id: schema.schools.id,
      name: schema.schools.name,
      slug: schema.schools.slug,
      city: schema.schools.city,
      board: schema.schools.board,
    })
    .from(schema.schools)
    .where(sql`${schema.schools.slug} = ${slug} and ${schema.schools.active}`)
    .limit(1);
  if (!school) throw notFound('school');
  const gradeRows = (await db.execute<{ grade: number }>(sql`
    select distinct pg.grade from product_grades pg
    join product_schools ps on ps.product_id = pg.product_id and ps.school_id = ${school.id}
    join products p on p.id = pg.product_id and p.status = 'active'
    order by pg.grade`)) as unknown as { grade: number }[];
  const grades = gradeRows.map((r) => r.grade);
  if (grade === null) return { school, grades, grade: null, kits: [], booklist: [] };

  // Without a location, show everything for the school; with one, only what can reach it.
  const [kits, booklist] = await Promise.all([
    listProducts(db, { schoolSlug: slug, grade, type: 'kit', pageSize: 60 }, opts),
    listProducts(db, { schoolSlug: slug, grade, type: 'standard', pageSize: 60 }, opts),
  ]);
  return { school, grades, grade, kits: kits.items, booklist: booklist.items };
}

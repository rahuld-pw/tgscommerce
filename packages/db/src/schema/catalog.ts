import { sql, type SQL } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { id, timestamps, tsvector } from './_helpers';
import { discountType, kitPricingMode, kitStockMode, productStatus, productType } from './enums';
import { schools } from './locations';

export const categories = pgTable(
  'categories',
  {
    id: id(),
    parentId: uuid('parent_id').references((): AnyPgColumn => categories.id),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    /** Materialised path of slugs, e.g. `books/textbooks`. Maintained by the catalog service. */
    path: text('path').notNull(),
    sort: integer('sort').notNull().default(0),
    returnWindowDays: smallint('return_window_days').notNull().default(7),
    returnPolicy: text('return_policy').notNull().default('damaged_or_wrong'),
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [index('categories_parent_idx').on(t.parentId), index('categories_path_idx').on(t.path)],
);

export const products = pgTable(
  'products',
  {
    id: id(),
    type: productType('type').notNull().default('standard'),
    status: productStatus('status').notNull().default('draft'),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull().default(''),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id),
    /** The brand's name, kept in step with `brand_id` (search, CSV). */
    brand: text('brand'),
    /** D-177; `brands` is declared below, hence the lazy reference. */
    brandId: uuid('brand_id').references((): AnyPgColumn => brands.id, { onDelete: 'set null' }),
    /** Approved reviews (D-182): count and sum of stars, kept by the review service. */
    ratingCount: integer('rating_count').notNull().default(0),
    ratingSum: integer('rating_sum').notNull().default(0),
    /** Our own brand (D-130): badge, filter and margin report. */
    privateLabel: boolean('private_label').notNull().default(false),
    /** D-204: sold only inside kits; hidden from listings and refused in the cart on its own. */
    kitOnly: boolean('kit_only').notNull().default(false),
    /** Offered as an add-on on the cart and checkout pages. */
    checkoutAddon: boolean('checkout_addon').notNull().default(false),
    /** Asks for a name to print (name labels) or a note (covering service). */
    personalised: boolean('personalised').notNull().default(false),
    board: text('board'),
    subject: text('subject'),
    language: text('language'),
    /** Book details (D-123); null for non-books. */
    author: text('author'),
    isbn: text('isbn'),
    edition: text('edition'),
    /** Optional (D-184). */
    hsnCode: text('hsn_code'),
    /** GST rate in basis points (500 = 5%). */
    gstRateBp: integer('gst_rate_bp').notNull(),
    openBoxDefault: boolean('open_box_default').notNull().default(false),
    attributes: jsonb('attributes').$type<Record<string, unknown>>().notNull().default({}),
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      (): SQL => sql`
        setweight(to_tsvector('simple', coalesce(${products.name}, '')), 'A') ||
        setweight(to_tsvector('simple', coalesce(${products.brand}, '') || ' ' || coalesce(${products.subject}, '') || ' ' || coalesce(${products.author}, '') || ' ' || coalesce(${products.isbn}, '')), 'B') ||
        setweight(to_tsvector('simple', coalesce(${products.description}, '')), 'C')`,
    ),
    ...timestamps(),
  },
  (t) => [
    index('products_category_status_idx').on(t.categoryId, t.status),
    index('products_brand_idx').on(t.brandId),
    index('products_search_idx').using('gin', t.searchVector),
    index('products_name_trgm_idx').using('gin', sql`${t.name} gin_trgm_ops`),
    check('products_gst_rate', sql`${t.gstRateBp} between 0 and 2800`),
  ],
);

export const productSchools = pgTable(
  'product_schools',
  {
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    schoolId: uuid('school_id')
      .notNull()
      .references(() => schools.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.schoolId] }),
    index('product_schools_school_idx').on(t.schoolId),
  ],
);

export const productGrades = pgTable(
  'product_grades',
  {
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    grade: smallint('grade').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.grade] }),
    index('product_grades_grade_idx').on(t.grade),
    check('product_grades_grade', sql`${t.grade} between -5 and 20`),
  ],
);

/** Sellable variants. Prices are GST-inclusive paise. */
export const skus = pgTable(
  'skus',
  {
    id: id(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    skuCode: text('sku_code').notNull().unique(),
    title: text('title').notNull(),
    options: jsonb('options').$type<Record<string, string>>().notNull().default({}),
    mrpPaise: integer('mrp_paise').notNull(),
    pricePaise: integer('price_paise').notNull(),
    hsnCode: text('hsn_code'),
    gstRateBp: integer('gst_rate_bp'),
    weightG: integer('weight_g').notNull().default(0),
    lengthMm: integer('length_mm').notNull().default(0),
    widthMm: integer('width_mm').notNull().default(0),
    heightMm: integer('height_mm').notNull().default(0),
    barcode: text('barcode'),
    sort: integer('sort').notNull().default(0),
    active: boolean('active').notNull().default(true),
    /** Days to restock when sold out; null = no back-orders (D-160). Standard SKUs only. */
    backorderDays: integer('backorder_days'),
    ...timestamps(),
  },
  (t) => [
    index('skus_product_idx').on(t.productId),
    index('skus_barcode_idx').on(t.barcode),
    check('skus_price_le_mrp', sql`${t.pricePaise} >= 0 and ${t.pricePaise} <= ${t.mrpPaise}`),
    check(
      'skus_backorder_days',
      sql`${t.backorderDays} is null or ${t.backorderDays} between 1 and 120`,
    ),
  ],
);

export const productImages = pgTable(
  'product_images',
  {
    id: id(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    skuId: uuid('sku_id').references(() => skus.id, { onDelete: 'cascade' }),
    storageKey: text('storage_key').notNull(),
    alt: text('alt').notNull().default(''),
    sort: integer('sort').notNull().default(0),
    ...timestamps(),
  },
  (t) => [index('product_images_product_idx').on(t.productId)],
);

/** A kit is a product of type `kit` with exactly one SKU; this row describes that SKU (DECISIONS D-002). */
export const kits = pgTable(
  'kits',
  {
    skuId: uuid('sku_id')
      .primaryKey()
      .references(() => skus.id, { onDelete: 'cascade' }),
    stockMode: kitStockMode('stock_mode').notNull().default('virtual'),
    pricingMode: kitPricingMode('pricing_mode').notNull().default('fixed'),
    kitDiscountType: discountType('kit_discount_type'),
    kitDiscountValue: integer('kit_discount_value'),
    schoolId: uuid('school_id').references(() => schools.id),
    grade: smallint('grade'),
    academicYear: text('academic_year'),
    /** What a packed kit holds, one line each, for the kit page (packed kits have no components). */
    contents: text('contents')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    ...timestamps(),
  },
  (t) => [
    index('kits_school_grade_idx').on(t.schoolId, t.grade),
    check(
      'kits_discount_pair',
      sql`(${t.kitDiscountType} is null) = (${t.kitDiscountValue} is null)`,
    ),
  ],
);

export const kitComponents = pgTable(
  'kit_components',
  {
    id: id(),
    kitSkuId: uuid('kit_sku_id')
      .notNull()
      .references(() => kits.skuId, { onDelete: 'cascade' }),
    componentSkuId: uuid('component_sku_id')
      .notNull()
      .references(() => skus.id),
    quantity: integer('quantity').notNull(),
    optional: boolean('optional').notNull().default(false),
    sort: integer('sort').notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('kit_components_unique').on(t.kitSkuId, t.componentSkuId),
    index('kit_components_component_idx').on(t.componentSkuId),
    check('kit_components_qty', sql`${t.quantity} > 0`),
    check('kit_components_not_self', sql`${t.kitSkuId} <> ${t.componentSkuId}`),
  ],
);

/** Kinds of hand-picked product links shown on the product page (D-109). */
export const PRODUCT_RELATION_KINDS = ['cross_sell', 'related'] as const;

/**
 * Admin-picked links from one product to another: "frequently bought together" (cross_sell) or
 * "related products". The product page tops these up with automatic picks (D-109).
 */
export const productRelations = pgTable(
  'product_relations',
  {
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    relatedProductId: uuid('related_product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: PRODUCT_RELATION_KINDS }).notNull(),
    sort: integer('sort').notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.kind, t.relatedProductId] }),
    index('product_relations_related_idx').on(t.relatedProductId),
    check('product_relations_kind', sql`${t.kind} in ('cross_sell', 'related')`),
    check('product_relations_not_self', sql`${t.productId} <> ${t.relatedProductId}`),
  ],
);

/** Kinds of admin-managed catalogue lists that products and kits are tagged with (D-123). */
export const CATALOG_TERM_KINDS = [
  'board',
  'stream',
  'subject',
  'medium',
  'publisher',
  'section',
] as const;
export type CatalogTermKind = (typeof CATALOG_TERM_KINDS)[number];

/** Boards, streams, subjects, mediums, publishers and class sections, managed in the admin. */
export const catalogTerms = pgTable(
  'catalog_terms',
  {
    id: id(),
    kind: text('kind', { enum: CATALOG_TERM_KINDS }).notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    sort: integer('sort').notNull().default(0),
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('catalog_terms_kind_slug').on(t.kind, t.slug),
    check(
      'catalog_terms_kind',
      sql`${t.kind} in ('board', 'stream', 'subject', 'medium', 'publisher', 'section')`,
    ),
  ],
);

export const productTerms = pgTable(
  'product_terms',
  {
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    termId: uuid('term_id')
      .notNull()
      .references(() => catalogTerms.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.termId] }),
    index('product_terms_term_idx').on(t.termId),
  ],
);

/**
 * Brands (D-177): name, logo and the manufacturer details shown on product pages (Legal
 * Metrology asks shops to show who made or imported a product). Anyone may read active rows.
 */
export const brands = pgTable(
  'brands',
  {
    id: id(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull().default(''),
    logoKey: text('logo_key'),
    website: text('website'),
    manufacturerName: text('manufacturer_name'),
    manufacturerAddress: text('manufacturer_address'),
    countryOfOrigin: text('country_of_origin'),
    active: boolean('active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('brands_name_lower_idx').on(sql`lower(${t.name})`),
    check('brands_name', sql`length(${t.name}) between 1 and 120`),
    check('brands_website', sql`${t.website} is null or ${t.website} ~ '^https?://'`),
  ],
);

/** Who we buy a brand from (D-177): staff-only contact and tax details. */
export const brandSuppliers = pgTable('brand_suppliers', {
  brandId: uuid('brand_id')
    .primaryKey()
    .references(() => brands.id, { onDelete: 'cascade' }),
  supplierName: text('supplier_name'),
  contactName: text('contact_name'),
  phone: text('phone'),
  email: text('email'),
  gstin: text('gstin'),
  address: text('address'),
  leadTimeDays: smallint('lead_time_days'),
  notes: text('notes').notNull().default(''),
  ...timestamps(),
});

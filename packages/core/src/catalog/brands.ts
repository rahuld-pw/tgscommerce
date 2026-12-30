import { randomUUID } from 'node:crypto';
import { type Executor, schema, sql, type Tx } from '@gk/db';
import {
  ALLOWED_IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  sniffImageType,
  type StorageProvider,
} from '@gk/storage';
import { type BrandInput, brandInputSchema, slugify } from '@gk/validators';
import { adminTx, type AdminContext, type Audit } from '../admin/tx';
import { assertCan } from '../authz';
import { invalid, notFound } from '../errors';

/**
 * Brands (D-177): a name, logo, description and the manufacturer details shown on product pages,
 * plus staff-only supplier details. Products point at a brand (`brand_id`); their `brand` text
 * is kept equal to the brand's name, so search and CSV keep working on the text.
 */

/** What shoppers see about a brand (product page, brand listing, app). */
export interface BrandPublic {
  id: string;
  name: string;
  slug: string;
  description: string;
  logoKey: string | null;
  website: string | null;
  manufacturerName: string | null;
  manufacturerAddress: string | null;
  countryOfOrigin: string | null;
}

export interface BrandSupplier {
  supplierName: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  address: string | null;
  leadTimeDays: number | null;
  notes: string;
}

export interface BrandAdminRow extends BrandPublic {
  active: boolean;
  products: number;
  supplierName: string | null;
  updatedAt: string;
}

export interface BrandDetail extends BrandPublic {
  active: boolean;
  products: number;
  supplier: BrandSupplier | null;
}

const PUBLIC_COLS = sql`b.id, b.name, b.slug, b.description, b.logo_key as "logoKey", b.website,
  b.manufacturer_name as "manufacturerName", b.manufacturer_address as "manufacturerAddress",
  b.country_of_origin as "countryOfOrigin"`;

/** Every brand, for the admin list (with product counts and the supplier's name). */
export async function listBrands(ctx: AdminContext): Promise<BrandAdminRow[]> {
  assertCan(ctx.actor, 'catalog.write');
  const rows = (await ctx.db.execute(sql`
    select ${PUBLIC_COLS}, b.active, b.updated_at::text as "updatedAt",
           (select count(*)::int from products p where p.brand_id = b.id) as products,
           s.supplier_name as "supplierName"
      from brands b left join brand_suppliers s on s.brand_id = b.id
     order by lower(b.name)`)) as unknown as BrandAdminRow[];
  return rows.map((r) => ({ ...r, products: Number(r.products) }));
}

/** One brand with its supplier details (admins). */
export async function getBrand(ctx: AdminContext, id: string): Promise<BrandDetail> {
  assertCan(ctx.actor, 'catalog.write');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound('brand');
  const [row] = (await ctx.db.execute(sql`
    select ${PUBLIC_COLS}, b.active,
           (select count(*)::int from products p where p.brand_id = b.id) as products
      from brands b where b.id = ${id}`)) as unknown as (BrandPublic & {
    active: boolean;
    products: number;
  })[];
  if (!row) throw notFound('brand');
  const [s] = (await ctx.db.execute(sql`
    select supplier_name as "supplierName", contact_name as "contactName", phone, email, gstin,
           address, lead_time_days as "leadTimeDays", notes
      from brand_suppliers where brand_id = ${id}`)) as unknown as BrandSupplier[];
  return { ...row, products: Number(row.products), supplier: s ?? null };
}

/** Brands for a picker (id + name), active ones first. */
export async function brandOptions(
  db: Executor,
): Promise<{ id: string; name: string; active: boolean }[]> {
  return (await db.execute(sql`
    select id, name, active from brands order by active desc, lower(name)`)) as unknown as {
    id: string;
    name: string;
    active: boolean;
  }[];
}

/** An active brand by slug, for the shop (null when missing or hidden). */
export async function brandBySlug(db: Executor, slug: string): Promise<BrandPublic | null> {
  const [row] = (await db.execute(sql`
    select ${PUBLIC_COLS} from brands b where b.slug = ${slug} and b.active`)) as unknown as BrandPublic[];
  return row ?? null;
}

/** An active brand by id, for product pages. */
export async function brandById(db: Executor, id: string): Promise<BrandPublic | null> {
  const [row] = (await db.execute(sql`
    select ${PUBLIC_COLS} from brands b where b.id = ${id} and b.active`)) as unknown as BrandPublic[];
  return row ?? null;
}

/** Active brands that have active products, for the shop's brand list and filters. */
export async function shopBrands(db: Executor): Promise<(BrandPublic & { products: number })[]> {
  const rows = (await db.execute(sql`
    select ${PUBLIC_COLS}, count(p.id)::int as products
      from brands b join products p on p.brand_id = b.id and p.status = 'active' and not p.kit_only
     where b.active
     group by b.id order by lower(b.name)`)) as unknown as (BrandPublic & { products: number })[];
  return rows.map((r) => ({ ...r, products: Number(r.products) }));
}

/** Upload a brand logo (≤ 5 MB, JPEG/PNG/WebP/AVIF); returns its storage key. */
export async function storeBrandLogo(
  ctx: AdminContext,
  storage: StorageProvider,
  bytes: Uint8Array,
): Promise<string> {
  assertCan(ctx.actor, 'catalog.write');
  if (bytes.byteLength === 0) throw invalid('empty file');
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw invalid('logo too large (max 5 MB)');
  const type = sniffImageType(bytes);
  if (!type) throw invalid('unsupported logo type (JPEG, PNG, WebP or AVIF)');
  const key = `brands/${randomUUID()}.${ALLOWED_IMAGE_TYPES[type]}`;
  await storage.put(key, bytes, type);
  return key;
}

/**
 * Create or update a brand (audited). `logoKey`: a new upload's key, `null` to remove the logo,
 * or `undefined` to keep it. Renaming a brand renames the `brand` text on its products.
 */
export async function saveBrand(
  ctx: AdminContext,
  raw: BrandInput,
  logoKey?: string | null,
): Promise<{ id: string }> {
  const input = brandInputSchema.parse(raw);
  return adminTx(ctx, 'catalog.write', async (tx, audit) => {
    const { id, supplier, ...fields } = input;
    const [clash] = (await tx.execute(sql`
      select id from brands where lower(name) = lower(${fields.name})
         and (${id ?? null}::uuid is null or id <> ${id ?? null}::uuid)`)) as unknown as {
      id: string;
    }[];
    if (clash) throw invalid('name: another brand has this name');
    let brandId: string;
    if (!id) {
      const [row] = await tx
        .insert(schema.brands)
        .values({ ...fields, ...(logoKey !== undefined ? { logoKey } : {}) })
        .returning();
      brandId = row!.id;
      await audit({ action: 'brand.create', entityType: 'brand', entityId: brandId, after: row });
    } else {
      const [before] = await tx
        .select()
        .from(schema.brands)
        .where(sql`${schema.brands.id} = ${id}`)
        .for('update');
      if (!before) throw notFound('brand');
      const [row] = await tx
        .update(schema.brands)
        .set({ ...fields, ...(logoKey !== undefined ? { logoKey } : {}), updatedAt: new Date() })
        .where(sql`${schema.brands.id} = ${id}`)
        .returning();
      brandId = id;
      if (before.name !== row!.name)
        await tx.execute(sql`update products set brand = ${row!.name}, updated_at = now()
                              where brand_id = ${id}`);
      await audit({
        action: 'brand.update',
        entityType: 'brand',
        entityId: id,
        before,
        after: row,
      });
    }
    if (supplier) {
      const [before] = await tx
        .select()
        .from(schema.brandSuppliers)
        .where(sql`${schema.brandSuppliers.brandId} = ${brandId}`);
      await tx
        .insert(schema.brandSuppliers)
        .values({ brandId, ...supplier })
        .onConflictDoUpdate({
          target: schema.brandSuppliers.brandId,
          set: { ...supplier, updatedAt: new Date() },
        });
      await audit({
        action: 'brand.supplier',
        entityType: 'brand',
        entityId: brandId,
        before: before ?? null,
        after: supplier,
      });
    }
    return { id: brandId };
  });
}

/** Delete a brand (audited). Its products keep their brand text but lose the link. */
export async function deleteBrand(ctx: AdminContext, id: string): Promise<void> {
  await adminTx(ctx, 'catalog.write', async (tx, audit) => {
    const [row] = await tx
      .delete(schema.brands)
      .where(sql`${schema.brands.id} = ${id}`)
      .returning();
    if (!row) throw notFound('brand');
    await audit({ action: 'brand.delete', entityType: 'brand', entityId: id, before: row });
  });
}

async function freeSlug(tx: Executor, name: string): Promise<string> {
  const base = slugify(name, 70) || 'brand';
  const rows = (await tx.execute(sql`
    select slug from brands where slug = ${base} or slug like ${`${base}-%`}`)) as unknown as {
    slug: string;
  }[];
  const taken = new Set(rows.map((r) => r.slug));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

/**
 * The brand for a product write (D-177): from the form's `brandId` (null = none), or, when the
 * write has no `brandId` (CSV import), the brand named by the `brand` text, added if missing.
 */
export async function resolveProductBrand(
  tx: Tx,
  audit: Audit,
  brandId: string | null | undefined,
  brandText: string | null | undefined,
): Promise<{ brandId: string | null; brand: string | null }> {
  if (brandId) {
    const [b] = await tx
      .select({ id: schema.brands.id, name: schema.brands.name })
      .from(schema.brands)
      .where(sql`${schema.brands.id} = ${brandId}`);
    if (!b) throw invalid('brandId: no such brand');
    return { brandId: b.id, brand: b.name };
  }
  if (brandId === null) return { brandId: null, brand: null };
  const name = brandText?.trim();
  if (!name) return { brandId: null, brand: null };
  const [found] = await tx
    .select({ id: schema.brands.id, name: schema.brands.name })
    .from(schema.brands)
    .where(sql`lower(${schema.brands.name}) = lower(${name})`);
  if (found) return { brandId: found.id, brand: found.name };
  const [row] = await tx
    .insert(schema.brands)
    .values({ name, slug: await freeSlug(tx, name) })
    .returning();
  await audit({ action: 'brand.create', entityType: 'brand', entityId: row!.id, after: row });
  return { brandId: row!.id, brand: row!.name };
}

/** Seed and migration helper: add brands for brand text that has none and link products. */
export async function linkTextBrands(db: Executor): Promise<number> {
  const names = (await db.execute(sql`
    select distinct on (lower(trim(brand))) trim(brand) as name from products
     where brand_id is null and brand is not null and trim(brand) <> ''`)) as unknown as {
    name: string;
  }[];
  for (const { name } of names) {
    const slug = await freeSlug(db, name);
    await db.execute(sql`insert into brands (name, slug) values (${name}, ${slug})
                         on conflict do nothing`);
  }
  const r = (await db.execute(sql`
    update products p set brand_id = b.id, brand = b.name from brands b
     where p.brand_id is null and lower(trim(p.brand)) = lower(b.name)`)) as unknown as {
    count: number;
  };
  return r.count;
}

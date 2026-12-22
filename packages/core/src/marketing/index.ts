import { randomUUID } from 'node:crypto';
import { type Executor, schema, sql } from '@gk/db';
import {
  ALLOWED_IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  sniffImageType,
  type StorageProvider,
} from '@gk/storage';
import {
  heroSlideInputSchema,
  popupInputSchema,
  sponsoredProductInputSchema,
  type HeroSlideInput,
  type PopupInput,
  type SponsoredProductInput,
} from '@gk/validators';
import { invalid, notFound } from '../errors';
import { uuidArray } from '../sql';
import { type AdminContext, adminTx } from '../admin/tx';
import { listProducts, type ProductCard } from '../catalog/queries';

type Theme = (typeof schema.MARKETING_THEMES)[number];
/** "Inside its time window" (to be wrapped in parentheses). Raw sql needs ISO strings, not Dates. */
const live = (t: { startsAt: unknown; endsAt: unknown }, now: Date) => {
  const at = sql`${now.toISOString()}::timestamptz`;
  return sql`${t.startsAt} is null or ${t.startsAt} <= ${at}) and (${t.endsAt} is null or ${t.endsAt} > ${at}`;
};

// ---------- Admin ----------

/**
 * Store an uploaded banner or pop-up picture and return its storage key. The type comes from
 * the file's magic bytes. The caller saves the key on the row; an unused object is harmless.
 */
export async function storeMarketingImage(
  ctx: AdminContext,
  storage: StorageProvider,
  bytes: Uint8Array,
): Promise<string> {
  if (bytes.byteLength === 0) throw invalid('empty file');
  if (bytes.byteLength > MAX_IMAGE_BYTES) throw invalid('image too large (max 5 MB)');
  const type = sniffImageType(bytes);
  if (!type) throw invalid('unsupported image type (JPEG, PNG, WebP or AVIF)');
  // Permission check before anything is written to storage.
  await adminTx(ctx, 'marketing.write', async () => undefined);
  const key = `marketing/${randomUUID()}.${ALLOWED_IMAGE_TYPES[type]}`;
  await storage.put(key, bytes, type);
  return key;
}

async function assertProduct(tx: Executor, id: string | null | undefined) {
  if (!id) return;
  const [p] = await tx
    .select({ id: schema.products.id })
    .from(schema.products)
    .where(sql`${schema.products.id} = ${id}`);
  if (!p) throw notFound('product');
}

/**
 * Hero slides for the admin list. A slide linked to an offer only shows while that offer runs
 * (see `homeMarketing`), so each row says whether its offer is running now and, if not, when
 * its next tier starts (`null` when it never will).
 */
export async function adminHeroSlides(ctx: AdminContext, now: Date = new Date()) {
  return adminTx(ctx, 'marketing.write', async (tx) => {
    const rows = await tx
      .select()
      .from(schema.heroSlides)
      .orderBy(schema.heroSlides.sort, schema.heroSlides.createdAt);
    const ids = [...new Set(rows.map((r) => r.offerCampaignId).filter(Boolean))] as string[];
    const at = now.toISOString();
    const states = ids.length
      ? ((await tx.execute(sql`
          select c.id,
            c.active and bool_or(t.starts_at <= ${at}::timestamptz
              and (t.ends_at is null or t.ends_at > ${at}::timestamptz)) as running,
            case when c.active then min(t.starts_at) filter (where t.starts_at > ${at}::timestamptz) end
              as next_start
          from offer_campaigns c left join offer_tiers t on t.campaign_id = c.id
          where c.id = any(${uuidArray(ids)})
          group by c.id, c.active`)) as unknown as {
          id: string;
          running: boolean | null;
          next_start: Date | string | null;
        }[])
      : [];
    const by = new Map(states.map((x) => [x.id, x]));
    return rows.map((r) => {
      const st = r.offerCampaignId ? by.get(r.offerCampaignId) : undefined;
      return {
        ...r,
        offer: r.offerCampaignId
          ? {
              running: !!st?.running,
              nextStart: st?.next_start ? new Date(st.next_start) : null,
            }
          : null,
      };
    });
  });
}

export async function saveHeroSlide(ctx: AdminContext, input: HeroSlideInput) {
  const v = heroSlideInputSchema.parse(input);
  return adminTx(ctx, 'marketing.write', async (tx, audit) => {
    await assertProduct(tx, v.productId);
    const values = {
      title: v.title,
      subtitle: v.subtitle ?? null,
      badge: v.badge ?? null,
      ctaLabel: v.ctaLabel ?? null,
      link: v.link,
      imageKey: v.imageKey ?? null,
      theme: v.theme,
      offerCampaignId: v.offerCampaignId ?? null,
      productId: v.productId ?? null,
      sort: v.sort,
      active: v.active,
      startsAt: v.startsAt ?? null,
      endsAt: v.endsAt ?? null,
    };
    return upsert(tx, audit, schema.heroSlides, 'hero_slide', v.id, values, ctx.actor.userId);
  });
}

export async function adminSponsoredProducts(ctx: AdminContext) {
  return adminTx(ctx, 'marketing.write', (tx) =>
    tx
      .select({
        id: schema.sponsoredProducts.id,
        productId: schema.sponsoredProducts.productId,
        productName: schema.products.name,
        productSlug: schema.products.slug,
        sponsor: schema.sponsoredProducts.sponsor,
        sort: schema.sponsoredProducts.sort,
        active: schema.sponsoredProducts.active,
        startsAt: schema.sponsoredProducts.startsAt,
        endsAt: schema.sponsoredProducts.endsAt,
      })
      .from(schema.sponsoredProducts)
      .innerJoin(
        schema.products,
        sql`${schema.products.id} = ${schema.sponsoredProducts.productId}`,
      )
      .orderBy(schema.sponsoredProducts.sort, schema.products.name),
  );
}

export async function saveSponsoredProduct(ctx: AdminContext, input: SponsoredProductInput) {
  const v = sponsoredProductInputSchema.parse(input);
  return adminTx(ctx, 'marketing.write', async (tx, audit) => {
    await assertProduct(tx, v.productId);
    const values = {
      productId: v.productId,
      sponsor: v.sponsor ?? null,
      sort: v.sort,
      active: v.active,
      startsAt: v.startsAt ?? null,
      endsAt: v.endsAt ?? null,
    };
    return upsert(
      tx,
      audit,
      schema.sponsoredProducts,
      'sponsored_product',
      v.id,
      values,
      ctx.actor.userId,
    );
  });
}

export async function adminPopups(ctx: AdminContext) {
  return adminTx(ctx, 'marketing.write', (tx) =>
    tx
      .select()
      .from(schema.marketingPopups)
      .orderBy(sql`${schema.marketingPopups.priority} desc`, schema.marketingPopups.name),
  );
}

export async function adminPopup(ctx: AdminContext, id: string) {
  const [row] = await adminTx(ctx, 'marketing.write', (tx) =>
    tx
      .select()
      .from(schema.marketingPopups)
      .where(sql`${schema.marketingPopups.id} = ${id}`),
  );
  if (!row) throw notFound('pop-up');
  return row;
}

export async function adminHeroSlide(ctx: AdminContext, id: string) {
  const [row] = await adminTx(ctx, 'marketing.write', (tx) =>
    tx
      .select()
      .from(schema.heroSlides)
      .where(sql`${schema.heroSlides.id} = ${id}`),
  );
  if (!row) throw notFound('slide');
  return row;
}

export async function savePopup(ctx: AdminContext, input: PopupInput) {
  const v = popupInputSchema.parse(input);
  return adminTx(ctx, 'marketing.write', async (tx, audit) => {
    await assertProduct(tx, v.productId);
    const values = {
      name: v.name,
      title: v.title,
      body: v.body ?? null,
      imageKey: v.imageKey ?? null,
      ctaLabel: v.ctaLabel ?? null,
      link: v.link ?? null,
      couponCode: v.couponCode ?? null,
      productId: v.productId ?? null,
      theme: v.theme,
      trigger: v.trigger,
      delaySeconds: v.delaySeconds,
      frequency: v.frequency,
      audience: v.audience,
      pages: v.pages,
      priority: v.priority,
      active: v.active,
      startsAt: v.startsAt ?? null,
      endsAt: v.endsAt ?? null,
    };
    return upsert(
      tx,
      audit,
      schema.marketingPopups,
      'marketing_popup',
      v.id,
      values,
      ctx.actor.userId,
    );
  });
}

type MarketingTable =
  typeof schema.heroSlides | typeof schema.sponsoredProducts | typeof schema.marketingPopups;

async function upsert(
  tx: Executor,
  audit: Parameters<Parameters<typeof adminTx>[2]>[1],
  table: MarketingTable,
  entityType: string,
  id: string | null | undefined,
  values: Record<string, unknown>,
  userId: string,
): Promise<{ id: string }> {
  if (id) {
    const [before] = await tx
      .select()
      .from(table)
      .where(sql`${table.id} = ${id}`)
      .for('update');
    if (!before) throw notFound(entityType.replace('_', ' '));
    const [after] = await tx
      .update(table)
      .set({ ...values, updatedAt: new Date() })
      .where(sql`${table.id} = ${id}`)
      .returning();
    await audit({ action: `${entityType}.update`, entityType, entityId: id, before, after });
    return { id };
  }
  const [row] = await tx
    .insert(table)
    // Each caller passes the column set of its own table; the union type cannot express that.
    .values({ ...values, createdBy: userId } as never)
    .returning();
  await audit({ action: `${entityType}.create`, entityType, entityId: row!.id, after: row });
  return { id: row!.id };
}

/** Delete a slide, sponsored placement or pop-up (audited). */
export async function deleteMarketingItem(
  ctx: AdminContext,
  kind: 'slide' | 'sponsored' | 'popup',
  id: string,
) {
  const [table, entityType] =
    kind === 'slide'
      ? [schema.heroSlides, 'hero_slide']
      : kind === 'sponsored'
        ? [schema.sponsoredProducts, 'sponsored_product']
        : [schema.marketingPopups, 'marketing_popup'];
  await adminTx(ctx, 'marketing.write', async (tx, audit) => {
    const [before] = await tx
      .delete(table)
      .where(sql`${table.id} = ${id}`)
      .returning();
    if (!before) throw notFound(entityType.replace('_', ' '));
    await audit({ action: `${entityType}.delete`, entityType, entityId: id, before });
  });
}

// ---------- Storefront ----------

export interface HeroSlide {
  id: string;
  title: string;
  subtitle: string | null;
  badge: string | null;
  ctaLabel: string | null;
  link: string;
  imageKey: string | null;
  theme: Theme;
  /** Live tier of the linked offer campaign, if one is running now. */
  offer: { label: string; endsAt: Date | null } | null;
  product: ProductCard | null;
}

export interface SponsoredCard extends ProductCard {
  sponsor: string | null;
}

export interface MarketingPopup {
  id: string;
  title: string;
  body: string | null;
  imageKey: string | null;
  ctaLabel: string | null;
  link: string | null;
  couponCode: string | null;
  theme: Theme;
  trigger: 'load' | 'delay' | 'scroll' | 'exit';
  delaySeconds: number;
  frequency: 'once' | 'daily' | 'session' | 'always';
  pages: 'home' | 'shop' | 'all';
  /** Bumps when the pop-up is edited, so a changed pop-up may show again. */
  version: string;
  product: SponsoredCard | null;
}

function tierLabel(t: { label: string | null; discountType: string; value: number }) {
  if (t.label) return t.label;
  return t.discountType === 'percent'
    ? `${t.value / 100}% off`
    : `₹${(t.value / 100).toLocaleString('en-IN')} off`;
}

/** Cards for products by id, in that order, priced like the shelf (server-owned). */
async function cards(db: Executor, ids: string[], pincode: string | null, now: Date) {
  if (ids.length === 0) return new Map<string, ProductCard>();
  const r = await listProducts(db, { ids, pageSize: ids.length }, { pincode, now });
  return new Map(r.items.map((c) => [c.id, c]));
}

/**
 * Home-page marketing: live slides (with their offer tier and product card) and sponsored
 * products. Read on the owner connection with explicit filters (active, time window, active
 * products), like the rest of the public catalogue reads.
 */
export async function homeMarketing(
  db: Executor,
  opts: { now?: Date; pincode?: string | null } = {},
): Promise<{ slides: HeroSlide[]; sponsored: SponsoredCard[] }> {
  const now = opts.now ?? new Date();
  const pincode = opts.pincode ?? null;
  const s = schema.heroSlides;
  const sp = schema.sponsoredProducts;
  const [slides, sponsoredRows] = await Promise.all([
    db
      .select()
      .from(s)
      .where(sql`${s.active} and (${live(s, now)})`)
      .orderBy(s.sort, s.createdAt)
      .limit(8),
    db
      .select({ productId: sp.productId, sponsor: sp.sponsor })
      .from(sp)
      .where(sql`${sp.active} and (${live(sp, now)})`)
      .orderBy(sp.sort, sp.createdAt)
      .limit(8),
  ]);

  const campaignIds = [
    ...new Set(slides.map((x) => x.offerCampaignId).filter(Boolean)),
  ] as string[];
  const tiers = campaignIds.length
    ? ((await db.execute(sql`
        select distinct on (t.campaign_id) t.campaign_id, t.label, t.discount_type, t.value, t.ends_at
          from offer_tiers t join offer_campaigns c on c.id = t.campaign_id
         where c.active and t.campaign_id = any(${uuidArray(campaignIds)})
           and t.starts_at <= ${now.toISOString()}::timestamptz
           and (t.ends_at is null or t.ends_at > ${now.toISOString()}::timestamptz)
         order by t.campaign_id, t.starts_at desc`)) as unknown as {
        campaign_id: string;
        label: string | null;
        discount_type: string;
        value: number;
        ends_at: Date | string | null;
      }[])
    : [];
  const tierBy = new Map(tiers.map((t) => [t.campaign_id, t]));

  const productIds = [
    ...new Set([
      ...slides.map((x) => x.productId).filter((x): x is string => !!x),
      ...sponsoredRows.map((x) => x.productId),
    ]),
  ];
  const cardBy = await cards(db, productIds, pincode, now);

  return {
    slides: slides
      // A slide that only promotes an offer is hidden while that offer is not running.
      .filter((x) => !x.offerCampaignId || tierBy.has(x.offerCampaignId))
      .map((x) => {
        const t = x.offerCampaignId ? tierBy.get(x.offerCampaignId) : undefined;
        return {
          id: x.id,
          title: x.title,
          subtitle: x.subtitle,
          badge: x.badge,
          ctaLabel: x.ctaLabel,
          link: x.link,
          imageKey: x.imageKey,
          theme: x.theme as Theme,
          offer: t
            ? {
                label: tierLabel({ label: t.label, discountType: t.discount_type, value: t.value }),
                endsAt: t.ends_at ? new Date(t.ends_at) : null,
              }
            : null,
          product: (x.productId && cardBy.get(x.productId)) || null,
        };
      }),
    sponsored: sponsoredRows.flatMap((r) => {
      const c = cardBy.get(r.productId);
      return c ? [{ ...c, sponsor: r.sponsor }] : [];
    }),
  };
}

/**
 * Pop-ups that may show for this visitor, highest priority first. With `page`, only those for
 * that page (at most 3); without, those for any page (at most 6) and the caller filters.
 */
export async function activePopups(
  db: Executor,
  opts: { page?: 'home' | 'shop'; signedIn: boolean; now?: Date; pincode?: string | null },
): Promise<MarketingPopup[]> {
  const now = opts.now ?? new Date();
  const p = schema.marketingPopups;
  const audience = opts.signedIn ? 'customers' : 'guests';
  const rows = await db
    .select()
    .from(p)
    .where(
      sql`${p.active} and (${live(p, now)}) and ${p.audience} in ('all', ${audience})
          and ${opts.page ? sql`${p.pages} in ('all', ${opts.page})` : sql`true`}`,
    )
    .orderBy(sql`${p.priority} desc`, p.createdAt)
    .limit(opts.page ? 3 : 6);
  const productIds = rows.map((r) => r.productId).filter((x): x is string => !!x);
  const cardBy = await cards(db, productIds, opts.pincode ?? null, now);
  return rows.map((r) => {
    const c = r.productId ? cardBy.get(r.productId) : undefined;
    return {
      id: r.id,
      title: r.title,
      body: r.body,
      imageKey: r.imageKey,
      ctaLabel: r.ctaLabel,
      link: r.link,
      couponCode: r.couponCode,
      theme: r.theme as Theme,
      trigger: r.trigger as MarketingPopup['trigger'],
      delaySeconds: r.delaySeconds,
      frequency: r.frequency as MarketingPopup['frequency'],
      pages: r.pages as MarketingPopup['pages'],
      version: r.updatedAt.getTime().toString(36),
      product: c ? { ...c, sponsor: null } : null,
    };
  });
}

/** Choices for the admin forms: active products and offer campaigns. */
export async function marketingOptions(ctx: AdminContext) {
  return adminTx(ctx, 'marketing.write', async (tx) => {
    const [products, campaigns] = await Promise.all([
      tx
        .select({ value: schema.products.id, label: schema.products.name })
        .from(schema.products)
        .where(sql`${schema.products.status} = 'active'`)
        .orderBy(schema.products.name),
      tx
        .select({ value: schema.offerCampaigns.id, label: schema.offerCampaigns.name })
        .from(schema.offerCampaigns)
        .where(sql`${schema.offerCampaigns.active}`)
        .orderBy(schema.offerCampaigns.name),
    ]);
    return { products, campaigns };
  });
}

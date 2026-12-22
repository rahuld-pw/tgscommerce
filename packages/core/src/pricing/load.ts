import { type Executor, schema, sql } from '@gk/db';
import {
  type Coupon,
  type LineTargets,
  type OfferCampaign,
  type OfferResolution,
  type ScopeRule,
  type ShippingRule,
} from '@gk/pricing';
import { TtlCache } from '../cache';
import { uuidArray } from '../sql';

/**
 * Pricing configuration is small and read on every listing, so it is cached in-process for a
 * short time and dropped on every admin change (`pricingChanged`). Other instances pick changes
 * up within the TTL. Tier switches need no invalidation: the engine evaluates tiers at `now`.
 */
const TTL_MS = 30_000;
const configCache = new TtlCache<string, unknown>(TTL_MS, 16);

export function pricingChanged(): void {
  configCache.clear();
  targetCache.clear();
}

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = configCache.get(key) as T | undefined;
  if (hit !== undefined) return hit;
  const value = await load();
  configCache.set(key, value);
  return value;
}

type ScopeRow = { scope: ScopeRule['scope']; refId: string | null; grade: number | null };

/** Active campaigns with all their tiers (the engine picks the live tier). */
export function loadOfferCampaigns(db: Executor): Promise<OfferCampaign[]> {
  return cached('campaigns', async () => {
    const campaigns = await db
      .select()
      .from(schema.offerCampaigns)
      .where(sql`${schema.offerCampaigns.active}`);
    if (campaigns.length === 0) return [];
    const ids = uuidArray(campaigns.map((c) => c.id));
    const [tiers, scopes] = await Promise.all([
      db
        .select()
        .from(schema.offerTiers)
        .where(sql`${schema.offerTiers.campaignId} = any(${ids})`)
        .orderBy(schema.offerTiers.startsAt),
      db
        .select()
        .from(schema.offerScopes)
        .where(sql`${schema.offerScopes.campaignId} = any(${ids})`),
    ]);
    return campaigns.map((c) => ({
      id: c.id,
      name: c.name,
      priority: c.priority,
      stackableWithCoupons: c.stackableWithCoupons,
      combinable: c.combinable,
      tiers: tiers
        .filter((t) => t.campaignId === c.id)
        .map((t) => ({
          id: t.id,
          startsAt: t.startsAt,
          endsAt: t.endsAt,
          discountType: t.discountType,
          value: t.value,
          maxDiscountPaise: t.maxDiscountPaise,
          label: t.label,
        })),
      scopes: scopes.filter((s) => s.campaignId === c.id).map(scopeOf),
    }));
  });
}

const scopeOf = (s: ScopeRow): ScopeRule => ({ scope: s.scope, refId: s.refId, grade: s.grade });

export function loadShippingRules(db: Executor): Promise<ShippingRule[]> {
  return cached('fee-rules', async () => {
    const rows = await db
      .select()
      .from(schema.shippingFeeRules)
      .where(sql`${schema.shippingFeeRules.active}`);
    return rows.map((r) => ({
      id: r.id,
      mode: r.mode,
      weightFromG: r.weightFromG,
      weightToG: r.weightToG,
      feePaise: r.feePaise,
      stepG: r.stepG,
      stepFeePaise: r.stepFeePaise,
      freeAbovePaise: r.freeAbovePaise,
      priority: r.priority,
    }));
  });
}

/**
 * `settings.offer_resolution`. Settings are readable by admins only under RLS, so call this with
 * an owner/service executor (it reads one public-safe key).
 */
export function loadOfferResolution(db: Executor): Promise<OfferResolution> {
  return cached('resolution', async () => {
    const [row] = await db
      .select({ value: schema.settings.value })
      .from(schema.settings)
      .where(sql`${schema.settings.key} = 'offer_resolution'`);
    return row?.value === 'combine' ? 'combine' : 'best_single';
  });
}

export interface SkuPricing extends LineTargets {
  skuCode: string;
  title: string;
  productName: string;
  unitPricePaise: number;
  unitMrpPaise: number;
  gstRateBp: number;
  weightG: number;
  active: boolean;
}

const targetCache = new TtlCache<string, SkuPricing>(TTL_MS, 50_000);

/** Drop cached SKU pricing facts (called on every catalogue change). */
export function invalidateSkuPricing(): void {
  targetCache.clear();
}

/** Price, GST, weight and offer targets (category ancestors, schools, grades) per SKU. */
export async function loadSkuPricing(
  db: Executor,
  skuIds: readonly string[],
): Promise<Map<string, SkuPricing>> {
  const out = new Map<string, SkuPricing>();
  const missing: string[] = [];
  for (const id of new Set(skuIds)) {
    const hit = targetCache.get(id);
    if (hit) out.set(id, hit);
    else missing.push(id);
  }
  if (missing.length === 0) return out;
  type Row = {
    sku_id: string;
    sku_code: string;
    title: string;
    product_id: string;
    product_name: string;
    price_paise: number;
    mrp_paise: number;
    gst_rate_bp: number;
    weight_g: number;
    is_kit: boolean;
    active: boolean;
    category_ids: string[];
    school_ids: string[];
    grades: number[];
  };
  const rows = (await db.execute(sql`
    select s.id as sku_id, s.sku_code, s.title, p.id as product_id, p.name as product_name,
      s.price_paise, s.mrp_paise, coalesce(s.gst_rate_bp, p.gst_rate_bp)::int as gst_rate_bp,
      s.weight_g, p.type = 'kit' as is_kit, (s.active and p.status = 'active') as active,
      array(select a.id::text from categories c join categories a
              on c.path = a.path or c.path like a.path || '/%'
            where c.id = p.category_id) as category_ids,
      array(select ps.school_id::text from product_schools ps where ps.product_id = p.id
            union select k.school_id::text from kits k where k.sku_id = s.id and k.school_id is not null)
        as school_ids,
      array(select pg.grade::int from product_grades pg where pg.product_id = p.id
            union select k.grade::int from kits k where k.sku_id = s.id and k.grade is not null)
        as grades
    from skus s join products p on p.id = s.product_id
    where s.id = any(${uuidArray(missing)})`)) as unknown as Row[];
  for (const r of rows) {
    const v: SkuPricing = {
      skuId: r.sku_id,
      skuCode: r.sku_code,
      title: r.title,
      productId: r.product_id,
      productName: r.product_name,
      categoryIds: r.category_ids,
      schoolIds: r.school_ids,
      grades: r.grades,
      isKit: r.is_kit,
      unitPricePaise: r.price_paise,
      unitMrpPaise: r.mrp_paise,
      gstRateBp: r.gst_rate_bp,
      weightG: r.weight_g,
      active: r.active,
    };
    targetCache.set(r.sku_id, v);
    out.set(r.sku_id, v);
  }
  return out;
}

/** A coupon by code (case-insensitive), with scopes. Coupons are not publicly readable: owner executor. */
export async function findCoupon(db: Executor, code: string): Promise<Coupon | null> {
  const trimmed = code.trim();
  if (!trimmed || trimmed.length > 40) return null;
  const [c] = await db
    .select()
    .from(schema.coupons)
    .where(sql`${schema.coupons.code} = ${trimmed}`)
    .limit(1);
  if (!c) return null;
  const scopes = await db
    .select()
    .from(schema.couponScopes)
    .where(sql`${schema.couponScopes.couponId} = ${c.id}`);
  return {
    id: c.id,
    code: c.code,
    type: c.type,
    value: c.value,
    maxDiscountPaise: c.maxDiscountPaise,
    minOrderPaise: c.minOrderPaise,
    startsAt: c.startsAt,
    endsAt: c.endsAt,
    usageLimit: c.usageLimit,
    perUserLimit: c.perUserLimit,
    firstOrderOnly: c.firstOrderOnly,
    stackableWithOffers: c.stackableWithOffers,
    allowedSchoolIds: c.allowedSchoolIds,
    allowedSegments: c.allowedSegments,
    ownerUserId: c.ownerUserId,
    active: c.active,
    scopes: scopes.map(scopeOf),
  };
}

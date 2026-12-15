import { schema, sql, withUserContext } from '@gk/db';
import { activeTier, type OfferTier } from '@gk/pricing';
import { assertCan } from '../authz';
import { invalid, notFound } from '../errors';
import { uuidArray } from '../sql';
import type { AdminContext } from './tx';

function read<T>(ctx: AdminContext, fn: Parameters<typeof withUserContext<T>>[2]) {
  assertCan(ctx.actor, 'pricing.write');
  return withUserContext(ctx.db, { userId: ctx.actor.userId }, fn);
}

export type CampaignState = 'live' | 'scheduled' | 'ended' | 'inactive';

export interface AdminCampaignRow {
  id: string;
  name: string;
  priority: number;
  active: boolean;
  stackableWithCoupons: boolean;
  combinable: boolean;
  state: CampaignState;
  currentTier: OfferTier | null;
  nextTier: OfferTier | null;
  firstStart: Date | null;
  lastEnd: Date | null;
  tierCount: number;
  scopeCount: number;
}

type TierRow = typeof schema.offerTiers.$inferSelect;
const tierOf = (t: TierRow): OfferTier => ({
  id: t.id,
  startsAt: t.startsAt,
  endsAt: t.endsAt,
  discountType: t.discountType,
  value: t.value,
  maxDiscountPaise: t.maxDiscountPaise,
  label: t.label,
});

export function campaignState(active: boolean, tiers: readonly OfferTier[], now: Date) {
  const current = activeTier({ tiers } as never, now);
  const next = tiers.find((t) => t.startsAt.getTime() > now.getTime()) ?? null;
  const state: CampaignState = !active
    ? 'inactive'
    : current
      ? 'live'
      : next
        ? 'scheduled'
        : 'ended';
  return { state, current, next };
}

export async function adminCampaigns(ctx: AdminContext, now: Date): Promise<AdminCampaignRow[]> {
  return read(ctx, async (tx) => {
    const [campaigns, tiers, scopes] = await Promise.all([
      tx
        .select()
        .from(schema.offerCampaigns)
        .orderBy(sql`${schema.offerCampaigns.priority} desc`, schema.offerCampaigns.name),
      tx.select().from(schema.offerTiers).orderBy(schema.offerTiers.startsAt),
      tx
        .select({ campaignId: schema.offerScopes.campaignId, n: sql<number>`count(*)::int` })
        .from(schema.offerScopes)
        .groupBy(schema.offerScopes.campaignId),
    ]);
    return campaigns.map((c) => {
      const ts = tiers.filter((t) => t.campaignId === c.id).map(tierOf);
      const { state, current, next } = campaignState(c.active, ts, now);
      const ends = ts.map((t) => t.endsAt);
      return {
        id: c.id,
        name: c.name,
        priority: c.priority,
        active: c.active,
        stackableWithCoupons: c.stackableWithCoupons,
        combinable: c.combinable,
        state,
        currentTier: current,
        nextTier: next,
        firstStart: ts[0]?.startsAt ?? null,
        lastEnd: ends.includes(null) ? null : (ends.at(-1) ?? null),
        tierCount: ts.length,
        scopeCount: scopes.find((s) => s.campaignId === c.id)?.n ?? 0,
      };
    });
  });
}

export interface ScopeView {
  scope: 'all' | 'category' | 'product' | 'sku' | 'kit' | 'school' | 'grade';
  refId: string | null;
  grade: number | null;
  /** Slug or SKU code of the target (what admins type). */
  key: string | null;
  /** Human name of the target. */
  label: string | null;
}

async function scopeLabels(
  tx: Parameters<Parameters<typeof withUserContext>[2]>[0],
  rows: { scope: ScopeView['scope']; refId: string | null; grade: number | null }[],
): Promise<ScopeView[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.refId).filter((x): x is string => !!x);
  const names = new Map<string, { key: string; label: string }>();
  if (ids.length) {
    const lit = uuidArray(ids);
    const found = (await tx.execute(sql`
      select id::text, slug as key, name as label from categories where id = any(${lit})
      union all select id::text, slug, name from products where id = any(${lit})
      union all select s.id::text, s.sku_code, p.name || ' – ' || s.title from skus s
        join products p on p.id = s.product_id where s.id = any(${lit})
      union all select id::text, slug, name from schools where id = any(${lit})`)) as unknown as {
      id: string;
      key: string;
      label: string;
    }[];
    for (const f of found) names.set(f.id, f);
  }
  return rows.map((r) => ({
    scope: r.scope,
    refId: r.refId,
    grade: r.grade,
    key: r.refId ? (names.get(r.refId)?.key ?? null) : null,
    label: r.refId ? (names.get(r.refId)?.label ?? null) : null,
  }));
}

export async function adminCampaign(ctx: AdminContext, id: string) {
  return read(ctx, async (tx) => {
    const [c] = await tx
      .select()
      .from(schema.offerCampaigns)
      .where(sql`${schema.offerCampaigns.id} = ${id}`);
    if (!c) throw notFound('campaign');
    const [tiers, scopes] = await Promise.all([
      tx
        .select()
        .from(schema.offerTiers)
        .where(sql`${schema.offerTiers.campaignId} = ${id}`)
        .orderBy(schema.offerTiers.startsAt),
      tx
        .select()
        .from(schema.offerScopes)
        .where(sql`${schema.offerScopes.campaignId} = ${id}`),
    ]);
    return { ...c, tiers: tiers.map(tierOf), scopes: await scopeLabels(tx, scopes) };
  });
}

export interface AdminCouponRow {
  id: string;
  code: string;
  description: string | null;
  type: 'percent' | 'flat' | 'free_shipping';
  value: number;
  maxDiscountPaise: number | null;
  minOrderPaise: number;
  startsAt: Date;
  endsAt: Date | null;
  usageLimit: number | null;
  active: boolean;
  /** Past its end (database clock). */
  expired: boolean;
  confirmed: number;
  reserved: number;
  discountGivenPaise: number;
}

export async function adminCoupons(ctx: AdminContext): Promise<AdminCouponRow[]> {
  return read(ctx, async (tx) => {
    const rows = (await tx.execute(sql`
      select c.id, c.code, c.description, c.type, c.value, c.max_discount_paise, c.min_order_paise,
        c.starts_at, c.ends_at, c.usage_limit, c.active,
        coalesce(c.ends_at <= now(), false) as expired,
        count(r.id) filter (where r.status = 'confirmed')::int as confirmed,
        count(r.id) filter (where r.status = 'reserved')::int as reserved,
        coalesce(sum(r.discount_paise) filter (where r.status = 'confirmed'), 0)::int as given
      from coupons c left join coupon_redemptions r on r.coupon_id = c.id
      group by c.id order by c.active desc, c.code`)) as unknown as Record<string, unknown>[];
    return rows.map((r) => ({
      id: r.id as string,
      code: r.code as string,
      description: r.description as string | null,
      type: r.type as AdminCouponRow['type'],
      value: r.value as number,
      maxDiscountPaise: r.max_discount_paise as number | null,
      minOrderPaise: r.min_order_paise as number,
      startsAt: new Date(r.starts_at as string),
      endsAt: r.ends_at ? new Date(r.ends_at as string) : null,
      usageLimit: r.usage_limit as number | null,
      active: r.active as boolean,
      expired: r.expired as boolean,
      confirmed: r.confirmed as number,
      reserved: r.reserved as number,
      discountGivenPaise: r.given as number,
    }));
  });
}

export async function adminCoupon(ctx: AdminContext, id: string) {
  return read(ctx, async (tx) => {
    const [c] = await tx
      .select()
      .from(schema.coupons)
      .where(sql`${schema.coupons.id} = ${id}`);
    if (!c) throw notFound('coupon');
    const scopes = await tx
      .select()
      .from(schema.couponScopes)
      .where(sql`${schema.couponScopes.couponId} = ${id}`);
    return { ...c, scopes: await scopeLabels(tx, scopes) };
  });
}

export async function adminShippingRules(ctx: AdminContext) {
  return read(ctx, (tx) =>
    tx
      .select()
      .from(schema.shippingFeeRules)
      .orderBy(schema.shippingFeeRules.mode, schema.shippingFeeRules.weightFromG),
  );
}

const SCOPE_KEYS = {
  category: sql`select id::text, slug as key from categories`,
  product: sql`select id::text, slug as key from products`,
  sku: sql`select id::text, sku_code as key from skus`,
  kit: sql`select k.sku_id::text as id, s.sku_code as key from kits k join skus s on s.id = k.sku_id`,
  school: sql`select id::text, slug as key from schools`,
} as const;

/**
 * Parse scope lines typed by an admin, one per line: `all`, `grade: 5`, or `<kind>: <key>` where
 * key is a category / product / school slug or a SKU / kit SKU code. Unknown keys are an error.
 */
export async function resolveScopeText(ctx: AdminContext, text: string) {
  const parsed: { kind: ScopeView['scope']; key: string; line: number }[] = [];
  const errors: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    if (line.toLowerCase() === 'all') return parsed.push({ kind: 'all', key: '', line: i + 1 });
    const m = /^(category|product|sku|kit|school|grade)\s*[:=]\s*(\S+)$/i.exec(line);
    if (!m) return errors.push(`line ${i + 1}: “${line}”`);
    parsed.push({ kind: m[1]!.toLowerCase() as ScopeView['scope'], key: m[2]!, line: i + 1 });
  });
  const out: { scope: ScopeView['scope']; refId: string | null; grade: number | null }[] = [];
  await read(ctx, async (tx) => {
    for (const p of parsed) {
      if (p.kind === 'all') out.push({ scope: 'all', refId: null, grade: null });
      else if (p.kind === 'grade') {
        const g = Number(p.key);
        if (!Number.isInteger(g) || g < -2 || g > 12) errors.push(`line ${p.line}: grade ${p.key}`);
        else out.push({ scope: 'grade', refId: null, grade: g });
      } else {
        const key =
          p.kind === 'sku' || p.kind === 'kit' ? p.key.toUpperCase() : p.key.toLowerCase();
        const rows = (await tx.execute(
          sql`select id from (${SCOPE_KEYS[p.kind]}) x where key = ${key}`,
        )) as unknown as { id: string }[];
        if (!rows[0]) errors.push(`line ${p.line}: no ${p.kind} “${p.key}”`);
        else out.push({ scope: p.kind, refId: rows[0].id, grade: null });
      }
    }
  });
  if (errors.length) throw invalid(`Scope: ${errors.join('; ')}`);
  return out;
}

/** The inverse of resolveScopeText, for editing. */
export function scopeText(scopes: readonly ScopeView[]): string {
  return scopes
    .map((s) =>
      s.scope === 'all'
        ? 'all'
        : s.scope === 'grade'
          ? `grade: ${s.grade}`
          : `${s.scope}: ${s.key ?? s.refId}`,
    )
    .join('\n');
}

/** Kits for scope hints. */
export async function adminScopeOptions(ctx: AdminContext) {
  return read(ctx, async (tx) => {
    const kits = (await tx.execute(sql`
      select s.sku_code, p.name from kits k
      join skus s on s.id = k.sku_id join products p on p.id = s.product_id
      order by p.name`)) as unknown as { sku_code: string; name: string }[];
    const categories = (await tx.execute(
      sql`select slug, path from categories order by path`,
    )) as unknown as { slug: string; path: string }[];
    const schools = (await tx.execute(
      sql`select id::text, slug, name from schools order by name`,
    )) as unknown as { id: string; slug: string; name: string }[];
    return { kits, categories, schools };
  });
}

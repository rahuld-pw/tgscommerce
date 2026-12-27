import { randomBytes, randomInt } from 'node:crypto';
import { type Database, type Executor, schema, sql, writeAudit } from '@gk/db';
import {
  DEFAULT_FUN_SETTINGS,
  type FunSettings,
  funSettingsSchema,
  type Prize,
} from '@gk/validators';
import type { AdminContext } from '../admin/tx';
import { adminTx } from '../admin/tx';
import { DomainError, invalid } from '../errors';
import { listProducts, type ProductCard } from '../catalog/queries';
import { addDaysIst, istMidnight, istParts } from '../time';

/** Deal of the day, scratch cards and spin-the-wheel (D-187). */
export const FUN_SETTINGS_KEY = 'fun_settings';

export async function getFunSettings(db: Executor): Promise<FunSettings> {
  const [row] = await db
    .select({ value: schema.settings.value })
    .from(schema.settings)
    .where(sql`${schema.settings.key} = ${FUN_SETTINGS_KEY}`);
  const parsed = funSettingsSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : DEFAULT_FUN_SETTINGS;
}

export async function saveFunSettings(ctx: AdminContext, input: unknown): Promise<FunSettings> {
  const parsed = funSettingsSchema.safeParse(input);
  if (!parsed.success) throw invalid(parsed.error.issues[0]?.message ?? 'settings are not valid');
  const next = parsed.data;
  return adminTx(ctx, 'marketing.write', async (tx, audit) => {
    if (next.dealProductId) {
      const [p] = (await tx.execute(
        sql`select 1 from ${schema.products} where id = ${next.dealProductId} and status = 'active'`,
      )) as unknown as unknown[];
      if (!p) throw invalid('choose an active product for the deal');
    }
    const before = await getFunSettings(tx);
    await tx.execute(sql`
      insert into ${schema.settings} (key, value, updated_at)
      values (${FUN_SETTINGS_KEY}, ${JSON.stringify(next)}::jsonb, now())
      on conflict (key) do update set value = excluded.value, updated_at = now()`);
    await audit({
      action: 'fun_settings.update',
      entityType: 'settings',
      entityId: null,
      before,
      after: next,
    });
    return next;
  });
}

// ---------------------------------------------------------------- deal of the day

const shelfPrice = (p: ProductCard) => p.offer?.pricePaise ?? p.pricePaise;
const saving = (p: ProductCard) => (p.mrpPaise > 0 ? (p.mrpPaise - shelfPrice(p)) / p.mrpPaise : 0);

/**
 * Today's deal: the product the admin picked, else the product with the biggest saving on its
 * MRP (as the home page's top deals rank them). Its price is its normal live price; the deal
 * ends at IST midnight or when its offer ends, whichever is first.
 */
export async function dealOfTheDay(
  db: Executor,
  opts: { pincode?: string | null; now?: Date } = {},
): Promise<{ product: ProductCard; endsAt: string } | null> {
  const now = opts.now ?? new Date();
  const s = await getFunSettings(db);
  let product: ProductCard | undefined;
  if (s.dealProductId) {
    const r = await listProducts(
      db,
      { ids: [s.dealProductId], pageSize: 1 },
      { pincode: opts.pincode ?? null, now },
    );
    product = r.items[0];
  }
  if (!product) {
    const r = await listProducts(
      db,
      { type: 'standard', pageSize: 60 },
      { pincode: opts.pincode ?? null, now },
    );
    product = r.items
      .filter((p) => saving(p) > 0)
      .sort((a, b) => saving(b) - saving(a) || a.name.localeCompare(b.name))[0];
  }
  if (!product) return null;
  const midnight = istMidnight(addDaysIst(istParts(now).date, 1));
  const offerEnd = product.offer?.endsAt ? new Date(product.offer.endsAt) : null;
  const endsAt = offerEnd && offerEnd < midnight ? offerEnd : midnight;
  return { product, endsAt: endsAt.toISOString() };
}

// ---------------------------------------------------------------- prizes

export interface PrizeView {
  label: string;
  kind: Prize['kind'];
  value: number;
  code: string | null;
  endsAt: string | null;
  minOrderPaise: number;
}

/** Weighted pick; `roll` in [0, total weight). Pure, for tests. */
export function pickPrize(prizes: readonly Prize[], roll: number): number {
  let acc = 0;
  for (let i = 0; i < prizes.length; i++) {
    acc += prizes[i]!.weight;
    if (roll < acc) return i;
  }
  return prizes.length - 1;
}

type DrawRow = {
  prize: Prize;
  code: string | null;
  ends_at: string | null;
  min_order_paise: number | null;
};

const view = (r: DrawRow): PrizeView => ({
  label: r.prize.label,
  kind: r.prize.kind,
  value: r.prize.value,
  code: r.code,
  endsAt: r.ends_at ? new Date(r.ends_at).toISOString() : null,
  minOrderPaise: r.min_order_paise ?? 0,
});

async function drawOf(
  db: Executor,
  userId: string,
  kind: 'scratch' | 'spin',
): Promise<PrizeView | null> {
  const [r] = (await db.execute(sql`
    select d.prize, c.code::text as code, c.ends_at, c.min_order_paise
    from ${schema.prizeDraws} d left join ${schema.coupons} c on c.id = d.coupon_id
    where d.user_id = ${userId} and d.kind = ${kind}`)) as unknown as DrawRow[];
  return r ? view(r) : null;
}

/** Pick a prize, make its personal one-use coupon and record the play, once per user and kind. */
async function play(
  db: Database,
  userId: string,
  kind: 'scratch' | 'spin',
  orderId: string | null,
  now: Date,
): Promise<{ index: number; prize: PrizeView }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`prize:${kind}:${userId}`}))`);
    const s = await getFunSettings(tx);
    const done = await drawOf(tx, userId, kind);
    if (done) {
      const index = s.prizes.findIndex((p) => p.label === done.label);
      return { index: Math.max(0, index), prize: done };
    }
    const total = s.prizes.reduce((a, p) => a + p.weight, 0);
    const index = pickPrize(s.prizes, randomInt(total));
    const prize = s.prizes[index]!;
    let couponId: string | null = null;
    if (prize.kind !== 'none') {
      const code = `WIN-${randomBytes(4).toString('hex').toUpperCase()}`;
      const [c] = await tx
        .insert(schema.coupons)
        .values({
          code,
          description: `Prize: ${prize.label}`,
          type: prize.kind,
          value: prize.value,
          maxDiscountPaise: prize.kind === 'percent' ? s.percentCapPaise : null,
          minOrderPaise: Math.max(s.minOrderPaise, prize.kind === 'flat' ? prize.value : 0),
          startsAt: new Date(now.getTime() - 60_000),
          endsAt: new Date(now.getTime() + s.validDays * 86_400_000),
          usageLimit: 1,
          perUserLimit: 1,
          stackableWithOffers: true,
          ownerUserId: userId,
        })
        .returning({ id: schema.coupons.id });
      couponId = c!.id;
    }
    const [d] = await tx
      .insert(schema.prizeDraws)
      .values({ userId, kind, orderId, prize, couponId })
      .returning({ id: schema.prizeDraws.id });
    await writeAudit(tx, {
      action: `prize.${kind}`,
      entityType: 'prize_draw',
      entityId: d!.id,
      actorType: 'user',
      actorId: userId,
      after: { prize, couponId },
    });
    return { index, prize: (await drawOf(tx, userId, kind))! };
  });
}

/** The customer's first online order that was not cancelled (it earns the scratch card). */
async function firstOrder(db: Executor, userId: string) {
  const [r] = (await db.execute(sql`
    select id, order_no from ${schema.orders}
    where user_id = ${userId} and channel = 'online' and status <> 'cancelled'
    order by placed_at asc limit 1`)) as unknown as { id: string; order_no: string }[];
  return r ?? null;
}

/** Scratch card on an order page: shown for the first order while scratch cards are on. */
export async function scratchStatus(
  db: Executor,
  userId: string,
  orderNo: string,
): Promise<{ eligible: boolean; prize: PrizeView | null }> {
  const prize = await drawOf(db, userId, 'scratch');
  if (prize) return { eligible: true, prize };
  const [s, first] = await Promise.all([getFunSettings(db), firstOrder(db, userId)]);
  return { eligible: s.scratchEnabled && first?.order_no === orderNo, prize: null };
}

export async function revealScratch(
  db: Database,
  userId: string,
  orderNo: string,
  now = new Date(),
): Promise<PrizeView> {
  const done = await drawOf(db, userId, 'scratch');
  if (done) return done;
  const [s, first] = await Promise.all([getFunSettings(db), firstOrder(db, userId)]);
  if (!s.scratchEnabled || first?.order_no !== orderNo)
    throw new DomainError('no_scratch_card', 'this order has no scratch card', 409);
  return (await play(db, userId, 'scratch', first.id, now)).prize;
}

/** Spin-the-wheel pop-up: on, segment labels, and the prize when this user already played. */
export async function spinStatus(
  db: Executor,
  userId: string | null,
): Promise<{ enabled: boolean; segments: string[]; played: PrizeView | null }> {
  const s = await getFunSettings(db);
  return {
    enabled: s.spinEnabled,
    segments: s.prizes.map((p) => p.label),
    played: userId ? await drawOf(db, userId, 'spin') : null,
  };
}

export async function spinWheel(
  db: Database,
  userId: string,
  now = new Date(),
): Promise<{ index: number; prize: PrizeView }> {
  const s = await getFunSettings(db);
  if (!s.spinEnabled) throw new DomainError('spin_off', 'the wheel is switched off', 409);
  return play(db, userId, 'spin', null, now);
}

/** Prizes the customer won, newest first (rewards page). */
export async function myPrizes(
  db: Executor,
  userId: string,
): Promise<(PrizeView & { used: boolean })[]> {
  const rows = (await db.execute(sql`
    select d.prize, c.code::text as code, c.ends_at, c.min_order_paise,
      exists (select 1 from ${schema.couponRedemptions} r where r.coupon_id = c.id and r.status <> 'released') as used
    from ${schema.prizeDraws} d left join ${schema.coupons} c on c.id = d.coupon_id
    where d.user_id = ${userId} and d.prize->>'kind' <> 'none'
    order by d.created_at desc`)) as unknown as (DrawRow & { used: boolean })[];
  return rows.map((r) => ({ ...view(r), used: r.used }));
}

/** Admin: plays and coupons used in the last `days` days, per kind and prize. */
export async function prizeStats(ctx: AdminContext, days = 30) {
  return adminTx(ctx, 'marketing.write', async (tx) => {
    const rows = (await tx.execute(sql`
      select d.kind, d.prize->>'label' as label, count(*)::int as plays,
        count(r.id)::int as used
      from ${schema.prizeDraws} d
      left join ${schema.couponRedemptions} r on r.coupon_id = d.coupon_id and r.status = 'confirmed'
      where d.created_at >= now() - make_interval(days => ${days})
      group by 1, 2 order by 1, 3 desc`)) as unknown as {
      kind: string;
      label: string;
      plays: number;
      used: number;
    }[];
    return [...rows];
  });
}

/** Products an admin can pick as the deal of the day. */
export async function dealProductOptions(db: Executor): Promise<{ id: string; name: string }[]> {
  const rows = (await db.execute(sql`
    select id, name from ${schema.products} where status = 'active' order by name limit 500`)) as unknown as {
    id: string;
    name: string;
  }[];
  return [...rows];
}

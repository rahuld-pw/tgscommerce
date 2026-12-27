import { randomBytes } from 'node:crypto';
import { type Database, type Executor, schema, sql, writeAudit } from '@gk/db';
import { DomainError, invalid } from '../errors';
import { enqueueNotices } from '../notifications/enqueue';
import { isBool, isNonNegativeInt, readSetting } from '../settings';
import { levelFor, levelStatus, type LevelStatus, withBonus } from './loyalty-levels';

/**
 * Loyalty points and referrals (D-131). Points are an append-only ledger. Customers earn on
 * completed orders (every shipment delivered or collected), lose the matching points when money
 * is refunded, and turn points into a personal one-time coupon at checkout, so discounts keep
 * going through packages/pricing (rule 5). A friend who signs up with a referral link and
 * completes a first order earns points for both.
 */

export interface LoyaltySettings {
  enabled: boolean;
  /** Basis points of the goods value earned as points value (100 = 1%). */
  earnBp: number;
  /** Paise one point is worth. */
  pointPaise: number;
  minRedeem: number;
  referrerPoints: number;
  refereePoints: number;
}

export async function loyaltySettings(db: Executor): Promise<LoyaltySettings> {
  const [enabled, earnBp, pointPaise, minRedeem, referrerPoints, refereePoints] = await Promise.all(
    [
      readSetting(db, 'loyalty_enabled', true, isBool),
      readSetting(db, 'loyalty_earn_bp', 100, isNonNegativeInt),
      readSetting(db, 'loyalty_point_paise', 100, isNonNegativeInt),
      readSetting(db, 'loyalty_min_redeem', 100, isNonNegativeInt),
      readSetting(db, 'referral_referrer_points', 100, isNonNegativeInt),
      readSetting(db, 'referral_referee_points', 50, isNonNegativeInt),
    ],
  );
  return {
    enabled,
    earnBp,
    pointPaise: Math.max(1, pointPaise),
    minRedeem: Math.max(1, minRedeem),
    referrerPoints,
    refereePoints,
  };
}

/** Points earned on a goods value (paise). Pure. */
export const pointsFor = (valuePaise: number, s: Pick<LoyaltySettings, 'earnBp' | 'pointPaise'>) =>
  Math.max(0, Math.floor((valuePaise * s.earnBp) / 10_000 / s.pointPaise));

export async function pointsBalance(db: Executor, userId: string): Promise<number> {
  const [r] = (await db.execute(sql`
    select coalesce(sum(points), 0)::int as n from ${schema.loyaltyLedger} where user_id = ${userId}`)) as unknown as {
    n: number;
  }[];
  return r?.n ?? 0;
}

export interface LoyaltyEntry {
  id: string;
  points: number;
  kind: string;
  note: string | null;
  orderNo: string | null;
  couponCode: string | null;
  createdAt: string;
}

export interface LoyaltySummary {
  balance: number;
  valuePaise: number;
  settings: LoyaltySettings;
  history: LoyaltyEntry[];
  referralCode: string;
  referrals: { joined: number; rewarded: number };
  /** Unused personal coupons made from points. */
  coupons: { code: string; valuePaise: number; endsAt: string | null }[];
  /** Silver / Gold level from the last 12 months (D-190). */
  level: LevelStatus;
}

export async function loyaltySummary(db: Database, userId: string): Promise<LoyaltySummary> {
  const [settings, balance, code, level] = await Promise.all([
    loyaltySettings(db),
    pointsBalance(db, userId),
    ensureReferralCode(db, userId),
    levelStatus(db, userId),
  ]);
  const history = (await db.execute(sql`
    select l.id, l.points, l.kind, l.note, o.order_no, c.code::text as coupon_code, l.created_at
      from ${schema.loyaltyLedger} l
      left join ${schema.orders} o on o.id = l.order_id
      left join ${schema.coupons} c on c.id = l.coupon_id
     where l.user_id = ${userId} order by l.created_at desc limit 30`)) as unknown as {
    id: string;
    points: number;
    kind: string;
    note: string | null;
    order_no: string | null;
    coupon_code: string | null;
    created_at: Date | string;
  }[];
  const [refs] = (await db.execute(sql`
    select count(*)::int as joined, count(*) filter (where status = 'rewarded')::int as rewarded
      from ${schema.referrals} where referrer_id = ${userId}`)) as unknown as {
    joined: number;
    rewarded: number;
  }[];
  const coupons = (await db.execute(sql`
    select c.code::text as code, c.value, c.ends_at from ${schema.coupons} c
     where c.owner_user_id = ${userId} and c.active
       and (c.ends_at is null or c.ends_at > now())
       and not exists (select 1 from ${schema.couponRedemptions} r
                        where r.coupon_id = c.id and r.status = 'confirmed')
     order by c.created_at desc`)) as unknown as {
    code: string;
    value: number;
    ends_at: Date | string | null;
  }[];
  return {
    balance,
    valuePaise: Math.max(0, balance) * settings.pointPaise,
    settings,
    level,
    referralCode: code,
    referrals: { joined: refs?.joined ?? 0, rewarded: refs?.rewarded ?? 0 },
    coupons: coupons.map((c) => ({
      code: c.code,
      valuePaise: Number(c.value),
      endsAt: c.ends_at ? new Date(c.ends_at).toISOString() : null,
    })),
    history: history.map((h) => ({
      id: h.id,
      points: Number(h.points),
      kind: h.kind,
      note: h.note,
      orderNo: h.order_no,
      couponCode: h.coupon_code,
      createdAt: new Date(h.created_at).toISOString(),
    })),
  };
}

// ---------------------------------------------------------------- earning

/**
 * Called when an order's derived status becomes `delivered` (inside the fulfilment tx). Earns
 * points on the goods value once per order, and settles a pending referral.
 */
export async function awardOrderPoints(
  tx: Executor,
  order: { id: string; userId: string; orderNo: string },
): Promise<void> {
  const s = await loyaltySettings(tx);
  if (!s.enabled) return;
  const [v] = (await tx.execute(sql`
    select coalesce(sum(line_total_paise), 0)::bigint as value
      from ${schema.orderItems} where order_id = ${order.id}`)) as unknown as { value: number }[];
  // Level bonus (D-190): the level before this order counts.
  const before = await levelStatus(tx, order.userId);
  const points = withBonus(pointsFor(Number(v?.value ?? 0), s), before.bonusBp);
  if (points > 0) {
    const rows = (await tx.execute(sql`
      insert into ${schema.loyaltyLedger} (user_id, points, kind, order_id, note)
      values (${order.userId}, ${points}, 'earn', ${order.id}, ${`Order ${order.orderNo}`})
      on conflict (order_id) where kind = 'earn' do nothing
      returning id`)) as unknown as unknown[];
    if (rows.length)
      await enqueueNotices(tx, [
        {
          userId: order.userId,
          templateKey: 'loyalty.earned',
          payload: { orderNo: order.orderNo, points, path: '/account/rewards' },
        },
      ]);
    const after = levelFor(before.earned12m + (rows.length ? points : 0), before.settings);
    if (rows.length && after.level !== before.level && after.level !== 'member')
      await enqueueNotices(tx, [
        {
          userId: order.userId,
          templateKey: 'loyalty.level',
          payload: {
            title: after.level === 'gold' ? 'Gold' : 'Silver',
            points: after.bonusBp / 100,
            path: '/account/rewards',
          },
        },
      ]);
  }
  const [ref] = (await tx.execute(sql`
    select id, referrer_id from ${schema.referrals}
     where referee_id = ${order.userId} and status = 'pending' for update`)) as unknown as {
    id: string;
    referrer_id: string;
  }[];
  if (!ref) return;
  await tx.execute(sql`
    update ${schema.referrals} set status = 'rewarded', rewarded_at = now(), order_id = ${order.id}
     where id = ${ref.id}`);
  for (const [userId, pts, note] of [
    [ref.referrer_id, s.referrerPoints, 'A friend you invited placed their first order'],
    [order.userId, s.refereePoints, 'Welcome bonus for joining with a referral'],
  ] as const) {
    if (pts <= 0) continue;
    await tx.execute(sql`
      insert into ${schema.loyaltyLedger} (user_id, points, kind, referral_id, note)
      values (${userId}, ${pts}, 'referral', ${ref.id}, ${note})
      on conflict (referral_id, user_id) where kind = 'referral' do nothing`);
  }
  await enqueueNotices(tx, [
    {
      userId: ref.referrer_id,
      templateKey: 'referral.rewarded',
      payload: { points: s.referrerPoints, path: '/account/rewards' },
    },
  ]);
}

/** Money refunded on a completed order takes back the points it earned (pro rata, once per refund). */
export async function reverseRefundPoints(
  tx: Executor,
  refund: { id: string; orderId: string; amountPaise: number },
): Promise<void> {
  const [earn] = (await tx.execute(sql`
    select user_id, points from ${schema.loyaltyLedger}
     where order_id = ${refund.orderId} and kind = 'earn'`)) as unknown as {
    user_id: string;
    points: number;
  }[];
  if (!earn) return;
  const s = await loyaltySettings(tx);
  const [back] = (await tx.execute(sql`
    select coalesce(-sum(l.points), 0)::int as n from ${schema.loyaltyLedger} l
      join ${schema.refunds} r on r.id = l.refund_id
     where l.kind = 'reversal' and r.order_id = ${refund.orderId}`)) as unknown as { n: number }[];
  const left = Number(earn.points) - (back?.n ?? 0);
  const pts = Math.min(left, pointsFor(refund.amountPaise, s));
  if (pts <= 0) return;
  await tx.execute(sql`
    insert into ${schema.loyaltyLedger} (user_id, points, kind, order_id, refund_id, note)
    values (${earn.user_id}, ${-pts}, 'reversal', ${refund.orderId}, ${refund.id}, 'Refund')
    on conflict (refund_id) where kind = 'reversal' do nothing`);
}

// ---------------------------------------------------------------- redeeming

const couponCode = () =>
  `PTS-${randomBytes(4).toString('hex').toUpperCase()}`.replace(/[^A-Z0-9-]/g, '');

/**
 * Turn points into a personal flat coupon (valid 90 days, one use, only for this customer,
 * combinable with offers). Returns the code.
 */
export async function redeemPoints(
  db: Database,
  userId: string,
  points: number,
  now = new Date(),
): Promise<{ code: string; valuePaise: number }> {
  if (!Number.isInteger(points) || points <= 0) throw invalid('choose how many points to use');
  const s = await loyaltySettings(db);
  if (!s.enabled) throw new DomainError('loyalty_off', 'points are switched off', 422);
  if (points < s.minRedeem)
    throw new DomainError('below_minimum', `use at least ${s.minRedeem} points`, 422, {
      min: s.minRedeem,
    });
  return db.transaction(async (tx) => {
    // One redemption at a time per customer.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`points:${userId}`}))`);
    const balance = await pointsBalance(tx, userId);
    if (points > balance)
      throw new DomainError('not_enough_points', 'you do not have that many points', 422, {
        balance,
      });
    const valuePaise = points * s.pointPaise;
    const code = couponCode();
    const [c] = await tx
      .insert(schema.coupons)
      .values({
        code,
        description: `${points} reward points`,
        type: 'flat',
        value: valuePaise,
        minOrderPaise: valuePaise,
        startsAt: new Date(now.getTime() - 60_000),
        endsAt: new Date(now.getTime() + 90 * 86_400_000),
        usageLimit: 1,
        perUserLimit: 1,
        stackableWithOffers: true,
        ownerUserId: userId,
      })
      .returning({ id: schema.coupons.id });
    await tx.insert(schema.loyaltyLedger).values({
      userId,
      points: -points,
      kind: 'redeem',
      couponId: c!.id,
      note: `Coupon ${code}`,
    });
    await writeAudit(tx, {
      action: 'loyalty.redeem',
      entityType: 'coupon',
      entityId: c!.id,
      actorType: 'user',
      actorId: userId,
      after: { points, valuePaise, code },
    });
    return { code, valuePaise };
  });
}

/** Admin correction (positive or negative), audited. */
export async function adjustPoints(
  db: Database,
  actorId: string,
  userId: string,
  points: number,
  note: string,
): Promise<void> {
  if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 1_000_000)
    throw invalid('points must be a whole number');
  const why = note.trim();
  if (why.length < 3) throw invalid('say why');
  await db.transaction(async (tx) => {
    await tx.insert(schema.loyaltyLedger).values({ userId, points, kind: 'adjust', note: why });
    await writeAudit(tx, {
      action: 'loyalty.adjust',
      entityType: 'user',
      entityId: userId,
      actorType: 'user',
      actorId,
      after: { points, note: why },
    });
  });
}

// ---------------------------------------------------------------- referrals

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newReferralCode(): string {
  const b = randomBytes(7);
  return Array.from(b, (x) => CODE_CHARS[x % CODE_CHARS.length]).join('');
}

/** The customer's share code (made on first use). */
export async function ensureReferralCode(db: Executor, userId: string): Promise<string> {
  const [p] = await db
    .select({ code: schema.profiles.referralCode })
    .from(schema.profiles)
    .where(sql`${schema.profiles.id} = ${userId}`);
  if (p?.code) return p.code;
  for (let i = 0; i < 5; i++) {
    const code = newReferralCode();
    const rows = (await db.execute(sql`
      update ${schema.profiles} set referral_code = ${code}
       where id = ${userId} and referral_code is null
         and not exists (select 1 from ${schema.profiles} x where x.referral_code = ${code})
       returning referral_code`)) as unknown as { referral_code: string }[];
    if (rows[0]) return rows[0].referral_code;
    const [again] = await db
      .select({ code: schema.profiles.referralCode })
      .from(schema.profiles)
      .where(sql`${schema.profiles.id} = ${userId}`);
    if (again?.code) return again.code;
  }
  throw new Error('could not make a referral code');
}

export const REFERRAL_CODE_RE = /^[A-Z2-9]{7}$/;

/**
 * Link a new customer to whoever invited them. Only customers without any order yet, not
 * yourself, and only once. Returns true when a referral was recorded.
 */
export async function recordReferral(
  db: Executor,
  refereeId: string,
  rawCode: string,
): Promise<boolean> {
  const code = rawCode.trim().toUpperCase();
  if (!REFERRAL_CODE_RE.test(code)) return false;
  const rows = (await db.execute(sql`
    insert into ${schema.referrals} (referrer_id, referee_id)
    select p.id, ${refereeId} from ${schema.profiles} p
     where p.referral_code = ${code} and p.id <> ${refereeId} and not p.is_blocked
       and not exists (select 1 from ${schema.orders} o where o.user_id = ${refereeId})
    on conflict (referee_id) do nothing
    returning id`)) as unknown as unknown[];
  return rows.length > 0;
}

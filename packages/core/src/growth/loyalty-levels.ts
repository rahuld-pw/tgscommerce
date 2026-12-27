import { randomBytes } from 'node:crypto';
import { type Database, type Executor, schema, sql, writeAudit } from '@gk/db';
import { enqueueNotices } from '../notifications/enqueue';
import { isBool, isNonNegativeInt, isPositiveInt, readSetting } from '../settings';
import { istParts } from '../time';

/**
 * Loyalty levels and birthday treats (D-190). Levels come from the points a customer earned on
 * orders in the last 365 days (kind `earn`, so redeeming never drops a level) and add a bonus on
 * new earnings. Birthday treats are a personal one-use coupon on a child's birthday (IST), once a
 * year per child; discounts still go through packages/pricing as a coupon (rule 5).
 */

export type LoyaltyLevel = 'member' | 'silver' | 'gold';

export interface LevelSettings {
  silverPoints: number;
  goldPoints: number;
  silverBonusBp: number;
  goldBonusBp: number;
}

export interface LevelStatus {
  level: LoyaltyLevel;
  /** Points earned on orders in the last 365 days. */
  earned12m: number;
  bonusBp: number;
  next: { level: Exclude<LoyaltyLevel, 'member'>; pointsToGo: number } | null;
  settings: LevelSettings;
}

export async function levelSettings(db: Executor): Promise<LevelSettings> {
  const [silverPoints, goldPoints, silverBonusBp, goldBonusBp] = await Promise.all([
    readSetting(db, 'loyalty_silver_points', 500, isPositiveInt),
    readSetting(db, 'loyalty_gold_points', 1500, isPositiveInt),
    readSetting(db, 'loyalty_silver_bonus_bp', 2500, isNonNegativeInt),
    readSetting(db, 'loyalty_gold_bonus_bp', 5000, isNonNegativeInt),
  ]);
  return {
    silverPoints,
    goldPoints: Math.max(goldPoints, silverPoints + 1),
    silverBonusBp,
    goldBonusBp,
  };
}

/** Pure: level, bonus and the next step for points earned in 12 months. */
export function levelFor(earned12m: number, s: LevelSettings): Omit<LevelStatus, 'settings'> {
  const e = Math.max(0, Math.floor(earned12m));
  if (e >= s.goldPoints) return { level: 'gold', earned12m: e, bonusBp: s.goldBonusBp, next: null };
  if (e >= s.silverPoints)
    return {
      level: 'silver',
      earned12m: e,
      bonusBp: s.silverBonusBp,
      next: { level: 'gold', pointsToGo: s.goldPoints - e },
    };
  return {
    level: 'member',
    earned12m: e,
    bonusBp: 0,
    next: { level: 'silver', pointsToGo: s.silverPoints - e },
  };
}

/** Pure: points with the level bonus added (rounded down). */
export const withBonus = (points: number, bonusBp: number) =>
  Math.floor((points * (10_000 + bonusBp)) / 10_000);

export async function levelStatus(
  db: Executor,
  userId: string,
  now: Date = new Date(),
): Promise<LevelStatus> {
  const since = new Date(now.getTime() - 365 * 86_400_000).toISOString();
  const [settings, rows] = await Promise.all([
    levelSettings(db),
    db.execute(sql`
      select coalesce(sum(points), 0)::int as n from ${schema.loyaltyLedger}
       where user_id = ${userId} and kind = 'earn' and created_at >= ${since}::timestamptz`),
  ]);
  const n = (rows as unknown as { n: number }[])[0]?.n ?? 0;
  return { ...levelFor(n, settings), settings };
}

// ---------------------------------------------------------------- birthdays

export interface BirthdaySettings {
  enabled: boolean;
  treatPaise: number;
  minOrderPaise: number;
  validDays: number;
}

export async function birthdaySettings(db: Executor): Promise<BirthdaySettings> {
  const [enabled, treatPaise, minOrderPaise, validDays] = await Promise.all([
    readSetting(db, 'birthday_enabled', true, isBool),
    readSetting(db, 'birthday_treat_paise', 10_000, isPositiveInt),
    readSetting(db, 'birthday_min_order_paise', 49_900, isNonNegativeInt),
    readSetting(db, 'birthday_valid_days', 14, isPositiveInt),
  ]);
  return { enabled, treatPaise, minOrderPaise: Math.max(minOrderPaise, treatPaise), validDays };
}

/**
 * Pure: "MM-DD" days whose birthdays are celebrated on an IST date. 29 February birthdays are
 * celebrated on 28 February in other years.
 */
export function birthdayKeys(istDate: string): string[] {
  const [y, m, d] = istDate.split('-').map(Number) as [number, number, number];
  const key = istDate.slice(5);
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  return m === 2 && d === 28 && !leap ? [key, '02-29'] : [key];
}

/**
 * Job `birthday-treats`: for each child with a birthday today (IST) whose parent is not blocked,
 * make one coupon and tell the parent. Idempotent per child and year.
 */
export async function runBirthdayTreats(
  db: Database,
  opts: { now: Date },
): Promise<{ treats: number; skipped?: string }> {
  const s = await birthdaySettings(db);
  if (!s.enabled) return { treats: 0, skipped: 'switched off' };
  const today = istParts(opts.now).date;
  const year = Number(today.slice(0, 4));
  const keys = birthdayKeys(today);
  return db.transaction(async (tx) => {
    const kids = (await tx.execute(sql`
      select c.id, c.user_id, c.name from ${schema.studentProfiles} c
        join ${schema.profiles} p on p.id = c.user_id
       where c.birth_date is not null and not p.is_blocked
         and to_char(c.birth_date, 'MM-DD') = any(${`{${keys.join(',')}}`}::text[])
         and not exists (select 1 from ${schema.birthdayTreats} b
                          where b.student_profile_id = c.id and b.year = ${year})
       order by c.id limit 500
       for update of c skip locked`)) as unknown as { id: string; user_id: string; name: string }[];
    for (const k of kids) {
      await makeTreat(tx, s, k, year, opts.now);
    }
    return { treats: kids.length };
  });
}

async function makeTreat(
  tx: Executor,
  s: BirthdaySettings,
  kid: { id: string; user_id: string; name: string },
  year: number,
  now: Date,
) {
  const code = `BDAY-${randomBytes(4).toString('hex').toUpperCase()}`;
  const [c] = await tx
    .insert(schema.coupons)
    .values({
      code,
      description: `Birthday treat for ${kid.name}`,
      type: 'flat',
      value: s.treatPaise,
      minOrderPaise: s.minOrderPaise,
      startsAt: new Date(now.getTime() - 60_000),
      endsAt: new Date(now.getTime() + s.validDays * 86_400_000),
      usageLimit: 1,
      perUserLimit: 1,
      stackableWithOffers: true,
      ownerUserId: kid.user_id,
    })
    .returning({ id: schema.coupons.id });
  const rows = (await tx.execute(sql`
    insert into ${schema.birthdayTreats} (student_profile_id, user_id, year, coupon_id)
    values (${kid.id}, ${kid.user_id}, ${year}, ${c!.id})
    on conflict (student_profile_id, year) do nothing returning id`)) as unknown as unknown[];
  if (!rows.length) {
    // Lost a race with another run: drop the spare coupon.
    await tx.execute(sql`delete from ${schema.coupons} where id = ${c!.id}`);
    return;
  }
  await writeAudit(tx, {
    actorType: 'job',
    actorId: null,
    action: 'birthday_treat.issue',
    entityType: 'coupon',
    entityId: c!.id,
    after: { studentProfileId: kid.id, year, valuePaise: s.treatPaise },
  });
  await enqueueNotices(tx, [
    {
      userId: kid.user_id,
      templateKey: 'birthday.treat',
      payload: {
        title: kid.name,
        coupon: code,
        amountPaise: s.treatPaise,
        path: '/account/rewards',
      },
    },
  ]);
}

export interface BirthdayTreat {
  childName: string;
  year: number;
  code: string | null;
  valuePaise: number;
  endsAt: string | null;
  used: boolean;
}

/** A parent's birthday treats, newest first. */
export async function myBirthdayTreats(db: Executor, userId: string): Promise<BirthdayTreat[]> {
  const rows = (await db.execute(sql`
    select c.name as child_name, b.year, k.code::text as code, k.value, k.ends_at,
           exists (select 1 from ${schema.couponRedemptions} r
                    where r.coupon_id = k.id and r.status = 'confirmed') as used
      from ${schema.birthdayTreats} b
      join ${schema.studentProfiles} c on c.id = b.student_profile_id
      left join ${schema.coupons} k on k.id = b.coupon_id
     where b.user_id = ${userId} order by b.created_at desc limit 20`)) as unknown as {
    child_name: string;
    year: number;
    code: string | null;
    value: number | null;
    ends_at: Date | string | null;
    used: boolean;
  }[];
  return rows.map((r) => ({
    childName: r.child_name,
    year: Number(r.year),
    code: r.code,
    valuePaise: Number(r.value ?? 0),
    endsAt: r.ends_at ? new Date(r.ends_at).toISOString() : null,
    used: !!r.used,
  }));
}

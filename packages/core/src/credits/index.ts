import { randomInt } from 'node:crypto';
import { type Database, type Executor, schema, sql, type Tx } from '@gk/db';
import type { CartQuote } from '../pricing/quote';
import { type AdminContext, adminTx } from '../admin/tx';
import { decryptCode, encryptCode, hashCode } from '../checkout/codes';
import { DomainError, invalid, notFound } from '../errors';
import { uuidArray } from '../sql';

/**
 * Gift cards and school credit notes (D-158): stored value spent at checkout as part (or all)
 * of an online payment. Every balance change is a `store_credit_moves` row in the same
 * transaction; `store_credits.balance_paise` is the running total of those rows.
 */
export type CreditKind = 'gift_card' | 'credit_note';

const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';
const CODE_LEN = 16;
const PURPOSE = 'credit';
/** The smallest online payment the provider accepts (₹1); see `holdCredit`. */
const MIN_ONLINE_PAISE = 100;

/** "abcd-efgh 1234…" → "ABCDEFGH1234…" (letters and digits only, upper case). */
export function normaliseCreditCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** "ABCDEFGHJKMNPQRS" → "ABCD-EFGH-JKMN-PQRS". */
export function formatCreditCode(code: string): string {
  return code.match(/.{1,4}/g)?.join('-') ?? code;
}

function newCode(): string {
  let out = '';
  for (let i = 0; i < CODE_LEN; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

type CreditRow = typeof schema.storeCredits.$inferSelect;

async function move(
  tx: Executor,
  credit: { id: string },
  m: {
    kind: 'issue' | 'hold' | 'release' | 'refund' | 'void';
    amountPaise: number;
    checkoutSessionId?: string | null;
    orderId?: string | null;
    refundId?: string | null;
    createdBy?: string | null;
    note?: string | null;
  },
) {
  if (m.amountPaise === 0) return;
  await tx.insert(schema.storeCreditMoves).values({ creditId: credit.id, ...m });
  if (m.kind !== 'issue')
    await tx.execute(sql`
      update ${schema.storeCredits} set balance_paise = balance_paise + ${m.amountPaise},
             updated_at = now()
       where id = ${credit.id}`);
}

// ------------------------------------------------------------------------------ admin

export interface IssueCreditInput {
  kind: CreditKind;
  amountPaise: number;
  /** Only this customer may spend it (credit notes for a family). */
  userId?: string | null;
  /** Spend only on this school's products and kits. */
  schoolId?: string | null;
  expiresAt?: Date | null;
  note?: string | null;
}

/** Issue a card or note. The plain code is returned once, for the admin to hand over. */
export async function issueCredit(
  ctx: AdminContext,
  pepper: string,
  input: IssueCreditInput,
): Promise<{ id: string; code: string }> {
  if (
    !Number.isInteger(input.amountPaise) ||
    input.amountPaise < 100 ||
    input.amountPaise > 10_000_000
  )
    throw invalid('the amount must be between ₹1 and ₹1,00,000');
  if (input.kind !== 'gift_card' && input.kind !== 'credit_note') throw invalid('unknown kind');
  if (input.expiresAt && input.expiresAt.getTime() <= Date.now())
    throw invalid('the expiry date must be in the future');
  return adminTx(ctx, 'credits.manage', async (tx, audit) => {
    const out = await insertCredit(tx, pepper, input, ctx.actor.userId);
    await audit({
      action: 'credit.issue',
      entityType: 'store_credit',
      entityId: out.id,
      after: {
        kind: input.kind,
        amountPaise: input.amountPaise,
        last4: out.code.slice(-4),
        userId: input.userId ?? null,
        schoolId: input.schoolId ?? null,
        expiresAt: input.expiresAt?.toISOString() ?? null,
      },
    });
    return out;
  });
}

/**
 * Create a card or note inside the caller's transaction, with its `issue` ledger row. The
 * caller checks permissions and writes the audit row (size exchanges use it, D-167).
 */
export async function insertCredit(
  tx: Executor,
  pepper: string,
  input: IssueCreditInput,
  issuedBy: string | null,
): Promise<{ id: string; code: string }> {
  const code = newCode();
  const [row] = await tx
    .insert(schema.storeCredits)
    .values({
      kind: input.kind,
      codeHash: hashCode(pepper, PURPOSE, code),
      codeCipher: encryptCode(pepper, code),
      last4: code.slice(-4),
      userId: input.userId ?? null,
      schoolId: input.schoolId ?? null,
      initialPaise: input.amountPaise,
      balancePaise: input.amountPaise,
      expiresAt: input.expiresAt ?? null,
      note: input.note?.trim() || null,
      issuedBy,
    })
    .returning({ id: schema.storeCredits.id });
  await move(tx, row!, {
    kind: 'issue',
    amountPaise: input.amountPaise,
    createdBy: issuedBy,
    note: input.note?.trim() || null,
  });
  return { id: row!.id, code };
}

/** The plain code of a credit (shown to its owner, e.g. on an exchange). */
export async function revealCreditCode(
  db: Executor,
  pepper: string,
  creditId: string,
): Promise<string | null> {
  const [c] = await db
    .select({ cipher: schema.storeCredits.codeCipher })
    .from(schema.storeCredits)
    .where(sql`${schema.storeCredits.id} = ${creditId}`);
  const code = c?.cipher ? decryptCode(pepper, c.cipher) : null;
  return code ? formatCreditCode(code) : null;
}

/** Stop a card or note from being spent; what is left is written off in the ledger. */
export async function voidCredit(ctx: AdminContext, id: string, note: string): Promise<void> {
  await adminTx(ctx, 'credits.manage', async (tx, audit) => {
    const [c] = await tx
      .select()
      .from(schema.storeCredits)
      .where(sql`${schema.storeCredits.id} = ${id}`)
      .for('update');
    if (!c) throw notFound('credit');
    if (c.status === 'void') return;
    await move(tx, c, {
      kind: 'void',
      amountPaise: -c.balancePaise,
      createdBy: ctx.actor.userId,
      note: note.trim() || null,
    });
    await tx
      .update(schema.storeCredits)
      .set({ status: 'void', updatedAt: sql`now()` })
      .where(sql`${schema.storeCredits.id} = ${id}`);
    await audit({
      action: 'credit.void',
      entityType: 'store_credit',
      entityId: id,
      before: { balancePaise: c.balancePaise },
      after: { status: 'void', note: note.trim() || null },
    });
  });
}

export interface CreditListRow {
  id: string;
  kind: CreditKind;
  last4: string;
  status: 'active' | 'void';
  initialPaise: number;
  balancePaise: number;
  expiresAt: string | null;
  schoolName: string | null;
  customer: string | null;
  note: string | null;
  createdAt: string;
}

export async function listCredits(
  ctx: AdminContext,
  opts: { q?: string; limit?: number } = {},
): Promise<CreditListRow[]> {
  const q = opts.q?.trim() ?? '';
  return adminTx(ctx, 'credits.manage', async (tx) => {
    const rows = (await tx.execute(sql`
      select c.id, c.kind, c.last4, c.status, c.initial_paise, c.balance_paise, c.expires_at,
             c.note, c.created_at, s.name as school_name,
             coalesce(p.full_name, p.phone, p.email::text) as customer
        from ${schema.storeCredits} c
        left join ${schema.schools} s on s.id = c.school_id
        left join ${schema.profiles} p on p.id = c.user_id
       where ${q} = '' or c.last4 = upper(right(${q}, 4)) or c.note ilike ${`%${q}%`}
          or p.phone like ${`%${q}%`} or p.email::text ilike ${`%${q}%`}
       order by c.created_at desc
       limit ${opts.limit ?? 200}`)) as unknown as Record<string, unknown>[];
    return rows.map((r) => ({
      id: r.id as string,
      kind: r.kind as CreditKind,
      last4: r.last4 as string,
      status: r.status as 'active' | 'void',
      initialPaise: Number(r.initial_paise),
      balancePaise: Number(r.balance_paise),
      expiresAt: r.expires_at ? new Date(r.expires_at as string).toISOString() : null,
      schoolName: (r.school_name as string | null) ?? null,
      customer: (r.customer as string | null) ?? null,
      note: (r.note as string | null) ?? null,
      createdAt: new Date(r.created_at as string).toISOString(),
    }));
  });
}

export interface CreditMoveRow {
  kind: string;
  amountPaise: number;
  orderNo: string | null;
  note: string | null;
  createdAt: string;
}

/** One credit with its ledger and, for admins, the code to show again. */
export async function creditDetail(
  ctx: AdminContext,
  pepper: string,
  id: string,
): Promise<(CreditListRow & { code: string | null; moves: CreditMoveRow[] }) | null> {
  return adminTx(ctx, 'credits.manage', async (tx) => {
    const [c] = await tx
      .select()
      .from(schema.storeCredits)
      .where(sql`${schema.storeCredits.id} = ${id}`);
    if (!c) return null;
    const [extra] = (await tx.execute(sql`
      select s.name as school_name, coalesce(p.full_name, p.phone, p.email::text) as customer
        from ${schema.storeCredits} c
        left join ${schema.schools} s on s.id = c.school_id
        left join ${schema.profiles} p on p.id = c.user_id
       where c.id = ${id}`)) as unknown as {
      school_name: string | null;
      customer: string | null;
    }[];
    const moves = (await tx.execute(sql`
      select m.kind, m.amount_paise, m.note, m.created_at, o.order_no
        from ${schema.storeCreditMoves} m
        left join ${schema.orders} o
          on o.id = m.order_id or (m.order_id is null and o.checkout_session_id = m.checkout_session_id)
       where m.credit_id = ${id}
       order by m.created_at, m.id`)) as unknown as Record<string, unknown>[];
    const code = decryptCode(pepper, c.codeCipher);
    return {
      id: c.id,
      kind: c.kind as CreditKind,
      last4: c.last4,
      status: c.status as 'active' | 'void',
      initialPaise: c.initialPaise,
      balancePaise: c.balancePaise,
      expiresAt: c.expiresAt?.toISOString() ?? null,
      schoolName: extra?.school_name ?? null,
      customer: extra?.customer ?? null,
      note: c.note,
      createdAt: c.createdAt.toISOString(),
      code: code ? formatCreditCode(code) : null,
      moves: moves.map((m) => ({
        kind: m.kind as string,
        amountPaise: Number(m.amount_paise),
        orderNo: (m.order_no as string | null) ?? null,
        note: (m.note as string | null) ?? null,
        createdAt: new Date(m.created_at as string).toISOString(),
      })),
    };
  });
}

// ----------------------------------------------------------------------- shopper side

export type CreditProblem = 'unknown' | 'void' | 'expired' | 'empty' | 'not_yours' | 'wrong_school';

const problemText: Record<CreditProblem, string> = {
  unknown: 'that gift card or credit note code is not valid',
  void: 'that gift card or credit note has been cancelled',
  expired: 'that gift card or credit note has expired',
  empty: 'that gift card or credit note has no balance left',
  not_yours: 'that credit note belongs to another account',
  wrong_school: 'that credit note is for another school’s books and kits',
};

export class CreditError extends DomainError {
  constructor(public problem: CreditProblem) {
    super(`credit_${problem}`, problemText[problem], 422, { problem });
  }
}

async function findByCode(tx: Executor, pepper: string, raw: string, lock: boolean) {
  const code = normaliseCreditCode(raw);
  if (code.length !== CODE_LEN) return null;
  const q = tx
    .select()
    .from(schema.storeCredits)
    .where(sql`${schema.storeCredits.codeHash} = ${hashCode(pepper, PURPOSE, code)}`);
  const [c] = lock ? await q.for('update') : await q;
  return c ?? null;
}

function usableProblem(c: CreditRow | null, userId: string, now: Date): CreditProblem | null {
  if (!c) return 'unknown';
  if (c.status === 'void') return 'void';
  if (c.expiresAt && c.expiresAt.getTime() <= now.getTime()) return 'expired';
  if (c.userId && c.userId !== userId) return 'not_yours';
  if (c.balancePaise <= 0) return 'empty';
  return null;
}

export interface CreditCheck {
  kind: CreditKind;
  last4: string;
  balancePaise: number;
  expiresAt: string | null;
  schoolName: string | null;
}

/** Balance check for the checkout form (rate-limit callers: codes are guessable only by brute force). */
export async function checkCredit(
  db: Database,
  pepper: string,
  input: { code: string; userId: string; now?: Date },
): Promise<CreditCheck> {
  const c = await findByCode(db, pepper, input.code, false);
  const problem = usableProblem(c, input.userId, input.now ?? new Date());
  if (problem) throw new CreditError(problem);
  const [school] = c!.schoolId
    ? await db
        .select({ name: schema.schools.name })
        .from(schema.schools)
        .where(sql`${schema.schools.id} = ${c!.schoolId}`)
    : [];
  return {
    kind: c!.kind as CreditKind,
    last4: c!.last4,
    balancePaise: c!.balancePaise,
    expiresAt: c!.expiresAt?.toISOString() ?? null,
    schoolName: school?.name ?? null,
  };
}

/** What a school's note may pay for in this quote: its products and kits, without shipping. */
async function schoolEligiblePaise(tx: Executor, schoolId: string, quote: CartQuote) {
  const skuIds = [...new Set(quote.lines.map((l) => l.skuId))];
  if (!skuIds.length) return 0;
  const ok = (await tx.execute(sql`
    select k.id from ${schema.skus} k
     where k.id = any(${uuidArray(skuIds)})
       and (exists (select 1 from ${schema.productSchools} ps
                     where ps.product_id = k.product_id and ps.school_id = ${schoolId})
            or exists (select 1 from ${schema.kits} kt
                        where kt.sku_id = k.id and kt.school_id = ${schoolId}))`)) as unknown as {
    id: string;
  }[];
  const set = new Set(ok.map((r) => r.id));
  return quote.lines.filter((l) => set.has(l.skuId)).reduce((a, l) => a + l.netPaise, 0);
}

/**
 * Hold credit for a checkout session (inside the checkout transaction, after the session row
 * exists). Uses as much as the balance allows, leaving either nothing or at least ₹1 to pay
 * online. Returns the amount held.
 */
export async function holdCredit(
  tx: Tx,
  pepper: string,
  input: { code: string; userId: string; sessionId: string; quote: CartQuote; now: Date },
): Promise<{ creditId: string; creditPaise: number }> {
  const c = await findByCode(tx, pepper, input.code, true);
  const problem = usableProblem(c, input.userId, input.now);
  if (problem) throw new CreditError(problem);
  const total = input.quote.totals.totalPaise;
  const cap = c!.schoolId ? await schoolEligiblePaise(tx, c!.schoolId, input.quote) : total;
  if (cap <= 0) throw new CreditError('wrong_school');
  let amount = Math.min(c!.balancePaise, cap, total);
  if (total - amount > 0 && total - amount < MIN_ONLINE_PAISE) amount = total - MIN_ONLINE_PAISE;
  if (amount <= 0) throw invalid('the order total is too small to split with a gift card');
  await move(tx, c!, { kind: 'hold', amountPaise: -amount, checkoutSessionId: input.sessionId });
  return { creditId: c!.id, creditPaise: amount };
}

/** Give back what a failed or expired session still holds. Idempotent. */
export async function releaseCreditHolds(tx: Executor, sessionIds: readonly string[]) {
  if (!sessionIds.length) return;
  const open = (await tx.execute(sql`
    select m.credit_id, m.checkout_session_id, sum(m.amount_paise)::int as net
      from ${schema.storeCreditMoves} m
     where m.checkout_session_id = any(${uuidArray(sessionIds)}) and m.kind in ('hold', 'release')
     group by m.credit_id, m.checkout_session_id
    having sum(m.amount_paise) < 0`)) as unknown as {
    credit_id: string;
    checkout_session_id: string;
    net: number;
  }[];
  for (const r of open) {
    await tx.execute(
      sql`select id from ${schema.storeCredits} where id = ${r.credit_id} for update`,
    );
    await move(
      tx,
      { id: r.credit_id },
      {
        kind: 'release',
        amountPaise: -Number(r.net),
        checkoutSessionId: r.checkout_session_id,
      },
    );
  }
}

/**
 * A late payment for a session whose hold lapsed (D-056): hold the same credit again. False when
 * the credit can no longer cover it (then the payment is refunded).
 */
export async function reholdCredit(
  tx: Tx,
  session: { id: string; creditId: string | null; creditPaise: number },
  now: Date,
): Promise<boolean> {
  if (!session.creditId || session.creditPaise <= 0) return true;
  const [held] = (await tx.execute(sql`
    select coalesce(sum(amount_paise), 0)::int as net from ${schema.storeCreditMoves}
     where checkout_session_id = ${session.id} and kind in ('hold', 'release')`)) as unknown as [
    { net: number },
  ];
  if (Number(held.net) <= -session.creditPaise) return true;
  const [c] = await tx
    .select()
    .from(schema.storeCredits)
    .where(sql`${schema.storeCredits.id} = ${session.creditId}`)
    .for('update');
  if (
    !c ||
    c.status !== 'active' ||
    (c.expiresAt && c.expiresAt.getTime() <= now.getTime()) ||
    c.balancePaise < session.creditPaise
  )
    return false;
  await move(tx, c, {
    kind: 'hold',
    amountPaise: -session.creditPaise,
    checkoutSessionId: session.id,
  });
  return true;
}

/**
 * Refund up to `amountPaise` of an order back onto the credit it was paid with (credit is
 * refunded first, D-158). Returns the refund row id and amount, or null when nothing went to credit.
 */
export async function refundToCredit(
  tx: Tx,
  input: {
    orderId: string;
    amountPaise: number;
    reason: string;
    shipmentId?: string | null;
    returnId?: string | null;
    createdBy?: string | null;
  },
): Promise<{ refundId: string; amountPaise: number } | null> {
  const [s] = (await tx.execute(sql`
    select cs.credit_id, cs.credit_paise from ${schema.orders} o
      join ${schema.checkoutSessions} cs on cs.id = o.checkout_session_id
     where o.id = ${input.orderId} and cs.credit_paise > 0`)) as unknown as {
    credit_id: string;
    credit_paise: number;
  }[];
  if (!s) return null;
  const [c] = await tx
    .select()
    .from(schema.storeCredits)
    .where(sql`${schema.storeCredits.id} = ${s.credit_id}`)
    .for('update');
  if (!c || c.status !== 'active') return null;
  const [{ used }] = (await tx.execute(sql`
    select coalesce(sum(amount_paise), 0)::int as used from ${schema.refunds}
     where order_id = ${input.orderId} and method = 'credit'`)) as unknown as [{ used: number }];
  const amount = Math.min(input.amountPaise, Number(s.credit_paise) - Number(used));
  if (amount <= 0) return null;
  const id = crypto.randomUUID();
  await tx.insert(schema.refunds).values({
    id,
    orderId: input.orderId,
    shipmentId: input.shipmentId ?? null,
    returnId: input.returnId ?? null,
    amountPaise: amount,
    reason: input.reason,
    method: 'credit',
    status: 'processed',
    processedAt: new Date(),
    idempotencyKey: `cr-${id}`.slice(0, 40),
    createdBy: input.createdBy ?? null,
  });
  await move(tx, c, {
    kind: 'refund',
    amountPaise: amount,
    orderId: input.orderId,
    refundId: id,
    note: input.reason,
  });
  return { refundId: id, amountPaise: amount };
}

/** Rebuild check: every balance equals the sum of its ledger. Returns the ids that differ. */
export async function creditBalanceMismatches(db: Executor): Promise<string[]> {
  const rows = (await db.execute(sql`
    select c.id from ${schema.storeCredits} c
      left join ${schema.storeCreditMoves} m on m.credit_id = c.id
     group by c.id, c.balance_paise
    having c.balance_paise <> coalesce(sum(m.amount_paise), 0)`)) as unknown as { id: string }[];
  return rows.map((r) => r.id);
}

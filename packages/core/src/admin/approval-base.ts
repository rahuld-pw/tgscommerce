import { type Executor, schema, sql } from '@gk/db';
import { readSetting } from '../settings';

/**
 * Second-admin approvals (D-193), the part other modules use: the limits and the request row.
 * The queue and the decision live in `approvals.ts`.
 */
export type ApprovalKind = 'offer' | 'write_off' | 'refund';

export interface ApprovalLimits {
  /** Percent offers deeper than this (basis points) need approval; 0 = never. */
  offerBp: number;
  /** Flat offers above this (paise) need approval; 0 = never. */
  offerFlatPaise: number;
  /** Write-offs worth more than this at cost; 0 = never. */
  writeOffPaise: number;
  /** Refunds above this; 0 = never. */
  refundPaise: number;
}

export const APPROVAL_SETTING_KEYS = {
  offerBp: 'approval_offer_bp',
  offerFlatPaise: 'approval_offer_flat_paise',
  writeOffPaise: 'approval_write_off_paise',
  refundPaise: 'approval_refund_paise',
} as const;

export const APPROVAL_DEFAULTS: ApprovalLimits = {
  offerBp: 3_000,
  offerFlatPaise: 50_000,
  writeOffPaise: 500_000,
  refundPaise: 500_000,
};

const isLimit = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

export async function approvalLimits(db: Executor): Promise<ApprovalLimits> {
  const keys = Object.keys(APPROVAL_SETTING_KEYS) as (keyof ApprovalLimits)[];
  const values = await Promise.all(
    keys.map((k) => readSetting(db, APPROVAL_SETTING_KEYS[k], APPROVAL_DEFAULTS[k], isLimit)),
  );
  return Object.fromEntries(keys.map((k, i) => [k, values[i]])) as unknown as ApprovalLimits;
}

/** Pure: does the limit (0 = off) hold this amount back? */
export const overLimit = (amount: number, limit: number) => limit > 0 && amount > limit;

/** Pure: an offer needs approval when any tier is deeper than the limits. */
export function offerNeedsApproval(
  tiers: { discountType: 'percent' | 'flat'; value: number }[],
  l: Pick<ApprovalLimits, 'offerBp' | 'offerFlatPaise'>,
): boolean {
  return tiers.some((t) =>
    t.discountType === 'percent'
      ? overLimit(t.value, l.offerBp)
      : overLimit(t.value, l.offerFlatPaise),
  );
}

/** Open an approval request (or return the open one for the same row). Call inside the tx. */
export async function requestApproval(
  tx: Executor,
  r: {
    kind: ApprovalKind;
    entityId?: string | null;
    summary: string;
    amountPaise?: number | null;
    payload?: unknown;
    requestedBy: string | null;
  },
): Promise<string> {
  if (r.entityId) {
    const [open] = (await tx.execute(sql`
      select id from ${schema.approvalRequests}
       where kind = ${r.kind} and entity_id = ${r.entityId} and status = 'pending'`)) as unknown as {
      id: string;
    }[];
    if (open) return open.id;
  }
  const [row] = await tx
    .insert(schema.approvalRequests)
    .values({
      kind: r.kind,
      entityId: r.entityId ?? null,
      summary: r.summary.slice(0, 300),
      amountPaise: r.amountPaise ?? null,
      payload: r.payload ?? null,
      requestedBy: r.requestedBy,
    })
    .returning({ id: schema.approvalRequests.id });
  return row!.id;
}

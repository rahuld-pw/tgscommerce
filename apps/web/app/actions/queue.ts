'use server';

import { revalidatePath } from 'next/cache';
import { callNextToken, issueQueueToken, takeQueueToken, updateQueueToken } from '@gk/core';
import { format, t } from '@/lib/i18n';
import { type FormState, runStore, str } from '@/server/admin-action';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { DomainError } from '@gk/core';

const Q = t.queue;
const paths = (loc: string) => [`/store/${loc}/queue`];

/** The desk gives a token to a walk-in (D-164). */
export const issueTokenAction = async (loc: string, _: FormState, fd: FormData) =>
  runStore(async (ctx) => {
    const tk = await issueQueueToken(ctx, {
      locationId: loc,
      name: str(fd, 'name') ?? null,
      ref: str(fd, 'ref') ?? null,
    });
    return format(Q.issued, { no: tk.tokenNo });
  }, paths(loc));

export const callNextAction = async (loc: string, _: FormState, fd: FormData) =>
  runStore(async (ctx) => {
    const tk = await callNextToken(ctx, { locationId: loc, counter: str(fd, 'counter') ?? null });
    return tk ? format(Q.called, { no: tk.tokenNo }) : Q.nobody;
  }, paths(loc));

export const updateTokenAction = async (
  loc: string,
  tokenId: string,
  action: 'call' | 'served' | 'skipped',
  _: FormState,
  fd: FormData,
) =>
  runStore(async (ctx) => {
    const tk = await updateQueueToken(ctx, {
      tokenId,
      action,
      counter: str(fd, 'counter') ?? null,
    });
    return action === 'call' ? format(Q.called, { no: tk.tokenNo }) : Q.statuses[tk.status];
  }, paths(loc));

export type QueueState = { ok: boolean; message: string; at: number } | null;

/** A parent at the store takes a token for their ready pickup. */
export async function takeTokenAction(
  orderNo: string,
  shipmentId: string,
  _: QueueState,
): Promise<QueueState> {
  const user = await requireUser(`/orders/${orderNo}`);
  try {
    const tk = await takeQueueToken(db(), { userId: user.userId, shipmentId });
    revalidatePath(`/orders/${orderNo}`);
    return { ok: true, message: format(Q.issued, { no: tk.tokenNo }), at: Date.now() };
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, message: e.message, at: Date.now() };
    throw e;
  }
}

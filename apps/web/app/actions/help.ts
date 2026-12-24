'use server';

import { revalidatePath } from 'next/cache';
import {
  answerHelpRequest,
  DomainError,
  openHelpRequest,
  replyToHelpRequest,
  resolveMyHelpRequest,
} from '@gk/core';
import { t } from '@/lib/i18n';
import { type FormState, runAdmin, runStore, str } from '@/server/admin-action';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { sendSoon } from '@/server/services';

const H = t.help;
const done = (message: string): FormState => ({ ok: true, message, at: Date.now() });
const failed = (e: unknown): FormState => {
  if (e instanceof DomainError) return { ok: false, message: e.message, at: Date.now() };
  throw e;
};

/** A customer raises a help request on their order (D-174). */
export async function openHelpAction(
  orderNo: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  const user = await requireUser(`/orders/${orderNo}`);
  try {
    await openHelpRequest(db(), user.userId, {
      orderNo,
      shipmentId: str(fd, 'shipmentId') ?? null,
      topic: str(fd, 'topic') ?? '',
      message: String(fd.get('message') ?? ''),
    });
  } catch (e) {
    return failed(e);
  }
  revalidatePath(`/orders/${orderNo}`);
  return done(H.sent);
}

export async function replyHelpAction(
  orderNo: string,
  requestId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  const user = await requireUser(`/orders/${orderNo}`);
  try {
    await replyToHelpRequest(db(), user.userId, requestId, String(fd.get('message') ?? ''));
  } catch (e) {
    return failed(e);
  }
  revalidatePath(`/orders/${orderNo}`);
  return done(H.sent);
}

export async function resolveHelpAction(
  orderNo: string,
  requestId: string,
  _: FormState,
): Promise<FormState> {
  const user = await requireUser(`/orders/${orderNo}`);
  try {
    await resolveMyHelpRequest(db(), user.userId, requestId);
  } catch (e) {
    return failed(e);
  }
  revalidatePath(`/orders/${orderNo}`);
  return done(H.solvedOk);
}

/** Staff reply from the store panel or admin (the button pressed says whether to resolve). */
export async function answerHelpAction(
  panel: 'store' | 'admin',
  requestId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  const run = panel === 'admin' ? runAdmin : runStore;
  const intent = str(fd, 'intent');
  const state = await run(
    async (ctx) => {
      await answerHelpRequest(ctx, requestId, {
        message: intent === 'resolve' ? null : String(fd.get('message') ?? ''),
        resolve: intent === 'resolve' || intent === 'sendResolve',
      });
      return intent === 'resolve' ? H.staff.resolvedOk : H.staff.answered;
    },
    panel === 'admin' ? ['/admin/help'] : ['/store'],
  );
  if (state?.ok) sendSoon();
  return state;
}

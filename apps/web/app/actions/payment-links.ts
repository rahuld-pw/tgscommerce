'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { Route } from 'next';
import { createPaymentLink, DomainError, verifyLinkCallback } from '@gk/core';
import { fakeCheckoutSignature, fakeId, fakePaymentsSecret } from '@gk/payments';
import { logger } from '@gk/logger';
import { t } from '@/lib/i18n';
import { requireUser } from '@/server/auth';
import { env } from '@/server/env';
import { fulfilmentActor, fulfilmentDeps, runFx } from '@/server/fulfilment';
import { absoluteUrl } from '@/server/seo';
import { payments, sendSoon } from '@/server/services';
import type { FormState } from '@/server/admin-action';

const L = t.paymentLinks;
const TOKEN = /^[A-Za-z0-9_-]{20,40}$/;

export type LinkState = (NonNullable<FormState> & { url?: string }) | null;

/** Staff (or an admin) make a link for what a pay-at-store pickup owes, and maybe send it. */
export async function staffPaymentLinkAction(
  shipmentId: string,
  _: LinkState,
  fd: FormData,
): Promise<LinkState> {
  let url: string | undefined;
  const send = fd.get('send') === '1';
  const state = await runFx(['store', 'admin'], async (deps, actor) => {
    const link = await createPaymentLink(deps, actor, { shipmentId, send });
    url = absoluteUrl(link.path);
    return send ? L.sent : L.made;
  });
  return state ? { ...state, url } : null;
}

/** The customer chooses to pay a pay-at-store pickup online now. */
export async function payOnlineAction(shipmentId: string): Promise<void> {
  const user = await requireUser('/account/orders');
  const link = await createPaymentLink(await fulfilmentDeps(), await fulfilmentActor(user), {
    shipmentId,
  });
  redirect(link.path as Route);
}

/** Razorpay handler result for a link: verified on the server, then the page shows the outcome. */
export async function verifyLinkPaymentAction(input: {
  token: string;
  providerOrderId: string;
  providerPaymentId: string;
  signature: string;
}): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  if (!TOKEN.test(input.token)) return { ok: false, message: L.closed };
  try {
    const r = await verifyLinkCallback(await fulfilmentDeps(), input);
    sendSoon();
    revalidatePath('/', 'layout');
    return {
      ok: true,
      url: `/pay/${input.token}?${r.outcome === 'refunded' ? 'refunded' : 'done'}=1`,
    };
  } catch (e) {
    if (!(e instanceof DomainError)) logger.warn({ err: e }, 'payment link verify failed');
    return { ok: false, message: e instanceof DomainError ? e.message : t.checkout.failed };
  }
}

/** Development/test only: "pays" a link with the fake provider. */
export async function fakeLinkPayAction(fd: FormData): Promise<void> {
  if ((await payments()).name !== 'fake') throw new Error('fake payments are disabled');
  const token = String(fd.get('token') ?? '');
  const providerOrderId = String(fd.get('providerOrderId') ?? '');
  if (!TOKEN.test(token)) redirect('/' as Route);
  if (fd.get('outcome') === 'fail') redirect(`/pay/${token}?failed=1` as Route);
  const providerPaymentId = fakeId('pay');
  let url = `/pay/${token}?failed=1`;
  try {
    const r = await verifyLinkCallback(await fulfilmentDeps(), {
      token,
      providerOrderId,
      providerPaymentId,
      signature: fakeCheckoutSignature(
        fakePaymentsSecret(env().SESSION_SECRET),
        providerOrderId,
        providerPaymentId,
      ),
    });
    url = `/pay/${token}?${r.outcome === 'refunded' ? 'refunded' : 'done'}=1`;
    sendSoon();
  } catch (e) {
    logger.warn({ err: e }, 'fake link payment failed');
  }
  redirect(url as Route);
}

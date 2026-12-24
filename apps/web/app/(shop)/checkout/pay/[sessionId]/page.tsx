import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { type CheckoutState, checkoutContact, DomainError, getCheckout } from '@gk/core';
import { Button } from '@gk/ui';
import { CheckoutSteps, SecureNote } from '@/components/cart/checkout-steps';
import { cancelCheckoutAction, fakePayAction } from '@/app/actions/cart';
import { RazorpayButton } from '@/components/cart/razorpay-button';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { requireUser } from '@/server/auth';
import { siteBrand } from '@/server/brand';
import { checkoutDeps } from '@/server/cart';
import { db } from '@/server/db';

export const metadata: Metadata = { title: 'Payment' };
export const dynamic = 'force-dynamic';

export default async function PayPage({
  params,
  searchParams,
}: PageProps<'/checkout/pay/[sessionId]'>) {
  const { sessionId } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/checkout/pay/${sessionId}`);
  let state: CheckoutState;
  try {
    state = await getCheckout(await checkoutDeps(), user.userId, sessionId);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'not_found') notFound();
    throw e;
  }
  if (state.orderNo) redirect(`/orders/${state.orderNo}?placed=1` as Route);
  const amount = formatInr(state.totalPaise - state.creditPaise);
  const live = state.status === 'payment_pending' && new Date(state.expiresAt) > new Date();

  return (
    <div className="mx-auto max-w-md space-y-6">
      <div className="flex justify-center">
        <CheckoutSteps current={2} />
      </div>
      <section className="space-y-4 rounded-[28px] bg-white p-5 shadow-card ring-1 ring-ink-300/60 sm:p-6">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-ink-900 via-accent-900 to-accent-700 p-5 text-white">
          <span
            aria-hidden="true"
            className="absolute -top-16 -right-10 size-48 rounded-full bg-white/10 blur-2xl"
          />
          <h1 className="relative text-sm font-semibold text-white/80">{t.checkout.payTitle}</h1>
          <p
            className="relative font-display text-4xl font-extrabold tabular-nums"
            data-testid="pay-amount"
          >
            {amount}
          </p>
          {state.creditPaise > 0 && (
            <p className="relative text-sm text-white/80" data-testid="pay-credit">
              {t.checkout.credit.paid}: {formatInr(state.creditPaise)}
            </p>
          )}
        </div>
        {sp.refunded && (
          <p
            role="alert"
            className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger"
            data-testid="pay-refunded"
          >
            {t.checkout.refunded}
          </p>
        )}
        {sp.failed && live && (
          <p
            role="alert"
            className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger"
            data-testid="pay-failed"
          >
            {t.checkout.failed}
          </p>
        )}
        {!live && !sp.refunded && (
          <p
            role="alert"
            className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger"
            data-testid="pay-expired"
          >
            {t.checkout.expired}
          </p>
        )}
        {live && state.payment?.provider === 'razorpay' && (
          <RazorpayButton
            sessionId={state.sessionId}
            keyId={state.payment.keyId}
            providerOrderId={state.payment.providerOrderId}
            amountPaise={state.payment.amountPaise}
            label={format(t.checkout.pay, { amount })}
            shopName={(await siteBrand()).name}
            prefill={await checkoutContact(db(), user.userId, state.sessionId).then((c) => ({
              name: c.name ?? user.fullName,
              contact: c.phone,
              email: c.email ?? user.email,
            }))}
          />
        )}
        {live && state.payment?.provider === 'fake' && (
          <form
            action={fakePayAction}
            className="space-y-2 rounded-2xl border border-dashed border-ink-300 bg-canvas p-4"
          >
            <p className="text-sm font-medium">{t.checkout.fakeTitle}</p>
            <p className="text-xs text-ink-500">{t.checkout.fakeIntro}</p>
            <input type="hidden" name="sessionId" value={state.sessionId} />
            <input type="hidden" name="providerOrderId" value={state.payment.providerOrderId} />
            <Button
              type="submit"
              name="outcome"
              value="pay"
              size="lg"
              className="h-12 w-full rounded-full"
              data-testid="fake-pay"
            >
              {t.checkout.fakeSucceed}
            </Button>
            <Button
              type="submit"
              name="outcome"
              value="fail"
              variant="secondary"
              className="w-full rounded-full"
            >
              {t.checkout.fakeFail}
            </Button>
          </form>
        )}
        {live ? (
          <form action={cancelCheckoutAction}>
            <input type="hidden" name="sessionId" value={state.sessionId} />
            <button
              type="submit"
              className="w-full text-center text-sm font-medium text-ink-700 hover:underline"
            >
              {t.checkout.cancel}
            </button>
          </form>
        ) : (
          <Link href="/cart" className="text-sm text-brand-700 underline">
            {t.checkout.review}
          </Link>
        )}
        <SecureNote />
      </section>
    </div>
  );
}

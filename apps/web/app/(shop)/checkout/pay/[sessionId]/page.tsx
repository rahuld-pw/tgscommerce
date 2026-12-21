import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { type CheckoutState, DomainError, getCheckout } from '@gk/core';
import { Button, Card } from '@gk/ui';
import { cancelCheckoutAction, fakePayAction } from '@/app/actions/cart';
import { RazorpayButton } from '@/components/cart/razorpay-button';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { requireUser } from '@/server/auth';
import { siteBrand } from '@/server/brand';
import { checkoutDeps } from '@/server/cart';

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
  const amount = formatInr(state.totalPaise);
  const live = state.status === 'payment_pending' && new Date(state.expiresAt) > new Date();

  return (
    <Card className="mx-auto max-w-md space-y-4">
      <h1 className="text-xl font-semibold">{t.checkout.payTitle}</h1>
      <p className="text-2xl font-semibold" data-testid="pay-amount">
        {amount}
      </p>
      {sp.refunded && (
        <p role="alert" className="text-sm text-danger" data-testid="pay-refunded">
          {t.checkout.refunded}
        </p>
      )}
      {sp.failed && live && (
        <p role="alert" className="text-sm text-danger" data-testid="pay-failed">
          {t.checkout.failed}
        </p>
      )}
      {!live && !sp.refunded && (
        <p role="alert" className="text-sm text-danger" data-testid="pay-expired">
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
          prefill={{ name: user.fullName, contact: user.phone, email: user.email }}
        />
      )}
      {live && state.payment?.provider === 'fake' && (
        <form
          action={fakePayAction}
          className="space-y-2 rounded-md border border-dashed border-ink-300 p-3"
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
            className="w-full"
            data-testid="fake-pay"
          >
            {t.checkout.fakeSucceed}
          </Button>
          <Button type="submit" name="outcome" value="fail" variant="secondary" className="w-full">
            {t.checkout.fakeFail}
          </Button>
        </form>
      )}
      {live ? (
        <form action={cancelCheckoutAction}>
          <input type="hidden" name="sessionId" value={state.sessionId} />
          <button type="submit" className="text-sm text-ink-700 underline">
            {t.checkout.cancel}
          </button>
        </form>
      ) : (
        <Link href="/cart" className="text-sm text-brand-700 underline">
          {t.checkout.review}
        </Link>
      )}
    </Card>
  );
}

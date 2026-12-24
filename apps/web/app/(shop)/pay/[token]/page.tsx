import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DomainError, paymentLinkPhone, paymentLinkView, startLinkPayment } from '@gk/core';
import { Button } from '@gk/ui';
import { fakeLinkPayAction } from '@/app/actions/payment-links';
import { SecureNote } from '@/components/cart/checkout-steps';
import { RazorpayButton } from '@/components/cart/razorpay-button';
import { format, t } from '@/lib/i18n';
import { formatInr, shortDate } from '@/lib/catalog-format';
import { siteBrand } from '@/server/brand';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { fulfilmentDeps } from '@/server/fulfilment';

export const metadata: Metadata = { title: 'Pay', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const L = t.paymentLinks;
const istDay = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(iso));

/**
 * Public pay page for a payment link (D-156). Anyone holding the link may pay; it shows the order
 * number, store and items but no customer details. The amount comes from the server.
 */
export default async function PayLinkPage({ params, searchParams }: PageProps<'/pay/[token]'>) {
  const { token } = await params;
  const sp = await searchParams;
  const view = await paymentLinkView(db(), env().CODE_PEPPER, token);
  if (!view) notFound();
  let start: Awaited<ReturnType<typeof startLinkPayment>> | null = null;
  let closed = view.status !== 'open';
  if (!closed) {
    try {
      start = await startLinkPayment(await fulfilmentDeps(), token);
    } catch (e) {
      if (!(e instanceof DomainError)) throw e;
      closed = true;
    }
  }
  const deps = await fulfilmentDeps();
  const amount = formatInr(view.amountPaise);
  const alert = (text: string, testId: string, tone = 'bg-danger/10 text-danger') => (
    <p
      role="alert"
      data-testid={testId}
      className={`rounded-xl px-3 py-2 text-sm font-medium ${tone}`}
    >
      {text}
    </p>
  );

  return (
    <div className="mx-auto max-w-md space-y-6">
      <section className="space-y-4 rounded-[28px] bg-white p-5 shadow-card ring-1 ring-ink-300/60 sm:p-6">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-ink-900 via-accent-900 to-accent-700 p-5 text-white">
          <span
            aria-hidden="true"
            className="absolute -top-16 -right-10 size-48 rounded-full bg-white/10 blur-2xl"
          />
          <h1 className="relative text-sm font-semibold text-white/80">{L.title}</h1>
          <p
            className="relative font-display text-4xl font-extrabold tabular-nums"
            data-testid="link-amount"
          >
            {amount}
          </p>
          <p className="relative mt-1 text-sm text-white/80">
            {format(L.order, { orderNo: view.orderNo, shipmentNo: view.shipmentNo })}
          </p>
        </div>
        <p className="text-sm text-ink-700">{format(L.collectAt, { store: view.storeName })}</p>
        <ul className="divide-y divide-ink-200 rounded-2xl bg-canvas px-4 text-sm ring-1 ring-ink-300/50">
          {view.items.map((i) => (
            <li key={i.name} className="flex justify-between gap-3 py-2">
              <span className="min-w-0">{i.name}</span>
              <span className="text-ink-500">× {i.quantity}</span>
            </li>
          ))}
        </ul>
        {view.status === 'paid' || sp.done
          ? alert(L.paid, 'link-paid', 'bg-success/10 text-success')
          : sp.refunded
            ? alert(L.refunded, 'link-refunded')
            : view.status === 'expired'
              ? alert(L.expired, 'link-expired')
              : closed
                ? alert(L.closed, 'link-closed')
                : null}
        {!closed && sp.failed && alert(L.failed, 'link-failed')}
        {!closed && start && deps.payments.name === 'razorpay' && (
          <RazorpayButton
            linkToken={token}
            keyId={start.keyId}
            providerOrderId={start.providerOrderId}
            amountPaise={start.amountPaise}
            label={format(L.pay, { amount })}
            shopName={(await siteBrand()).name}
            prefill={{ contact: await paymentLinkPhone(db(), env().CODE_PEPPER, token) }}
          />
        )}
        {!closed && start && deps.payments.name === 'fake' && (
          <form
            action={fakeLinkPayAction}
            className="space-y-2 rounded-2xl border border-dashed border-ink-300 bg-canvas p-4"
          >
            <p className="text-sm font-medium">{t.checkout.fakeTitle}</p>
            <p className="text-xs text-ink-500">{t.checkout.fakeIntro}</p>
            <input type="hidden" name="token" value={token} />
            <input type="hidden" name="providerOrderId" value={start.providerOrderId} />
            <Button
              type="submit"
              name="outcome"
              value="pay"
              size="lg"
              className="h-12 w-full rounded-full"
              data-testid="fake-link-pay"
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
        {!closed && (
          <p className="text-xs text-ink-500">
            {format(L.validUntil, { date: shortDate(istDay(view.expiresAt)) })}
          </p>
        )}
        <SecureNote />
      </section>
    </div>
  );
}

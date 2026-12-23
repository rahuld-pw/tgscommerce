'use client';

import { useActionState, useState } from 'react';
import { Button } from '@gk/ui';
import { staffPaymentLinkAction } from '@/app/actions/payment-links';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

const L = t.paymentLinks;

/**
 * Staff: a payment link for what a pay-at-store pickup owes (D-156). Copy it, share it on
 * WhatsApp, or have the shop send it through the customer's usual channels.
 */
export function PaymentLinkCard(props: { shipmentId: string; orderNo: string; duePaise: number }) {
  const [state, action, pending] = useActionState(
    staffPaymentLinkAction.bind(null, props.shipmentId),
    null,
  );
  const [copied, setCopied] = useState(false);
  const url = state?.ok ? state.url : undefined;
  return (
    <section
      className="space-y-3 rounded-2xl bg-white p-4 text-sm shadow-card ring-1 ring-ink-300/60"
      data-testid="payment-link"
    >
      <h2 className="font-semibold">{L.staffTitle}</h2>
      <p className="text-ink-700">{format(L.staffHint, { amount: formatInr(props.duePaise) })}</p>
      <form action={action} className="flex flex-wrap gap-2">
        <Button type="submit" name="send" value="0" variant="secondary" disabled={pending}>
          {L.make}
        </Button>
        <Button type="submit" name="send" value="1" disabled={pending}>
          {L.sendIt}
        </Button>
      </form>
      {state && (
        <p role="status" className={state.ok ? 'text-success' : 'text-danger'}>
          {state.message}
        </p>
      )}
      {url && (
        <div className="space-y-2 rounded-xl bg-canvas p-3 ring-1 ring-ink-300/50">
          <input
            readOnly
            value={url}
            aria-label={L.staffTitle}
            data-testid="payment-link-url"
            className="h-9 w-full rounded-lg border border-ink-300/80 bg-white px-2 font-mono text-xs"
            onFocus={(e) => e.currentTarget.select()}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                void navigator.clipboard.writeText(url).then(
                  () => setCopied(true),
                  () => {},
                )
              }
            >
              {copied ? L.copied : L.copy}
            </Button>
            <a
              className="inline-flex h-10 items-center rounded-full bg-[#25D366] px-4 font-semibold text-white"
              href={`https://wa.me/?text=${encodeURIComponent(format(L.shareText, { orderNo: props.orderNo, url }))}`}
              target="_blank"
              rel="noreferrer"
            >
              {L.whatsapp}
            </a>
          </div>
        </div>
      )}
    </section>
  );
}

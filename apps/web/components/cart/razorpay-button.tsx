'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@gk/ui';
import { verifyPaymentAction } from '@/app/actions/cart';
import { verifyLinkPaymentAction } from '@/app/actions/payment-links';
import { t } from '@/lib/i18n';

type RazorpayResponse = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};
type RazorpayCtor = new (opts: Record<string, unknown>) => {
  open(): void;
  on(e: string, fn: () => void): void;
};

function loadScript(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error('Razorpay missing')));
    s.onerror = () => reject(new Error('could not load Razorpay'));
    document.head.appendChild(s);
  });
}

/** Opens Razorpay Standard Checkout for a server-created order; the server verifies the result. */
export function RazorpayButton(props: {
  /** A checkout session, or a payment link token (D-156): exactly one of the two. */
  sessionId?: string;
  linkToken?: string;
  keyId: string;
  providerOrderId: string;
  amountPaise: number;
  label: string;
  /** Shop name shown in the Razorpay window (D-122). */
  shopName: string;
  prefill: { name?: string | null; contact?: string | null; email?: string | null };
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const Razorpay = await loadScript();
      const rzp = new Razorpay({
        key: props.keyId,
        order_id: props.providerOrderId,
        amount: props.amountPaise,
        currency: 'INR',
        name: props.shopName,
        // Only the values we have: an empty contact makes Razorpay ask for it again.
        prefill: Object.fromEntries(Object.entries(props.prefill).filter(([, v]) => !!v)),
        handler: async (r: RazorpayResponse) => {
          const signed = {
            providerOrderId: r.razorpay_order_id,
            providerPaymentId: r.razorpay_payment_id,
            signature: r.razorpay_signature,
          };
          const res = props.linkToken
            ? await verifyLinkPaymentAction({ token: props.linkToken, ...signed })
            : await verifyPaymentAction({ sessionId: props.sessionId ?? '', ...signed });
          if (res.ok) router.push(res.url as never);
          else {
            setError(res.message);
            setBusy(false);
          }
        },
        modal: { ondismiss: () => setBusy(false) },
      });
      rzp.on('payment.failed', () => setError(t.checkout.failed));
      rzp.open();
    } catch {
      setError(t.checkout.errors.payment_unavailable);
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <Button size="lg" className="w-full" onClick={open} disabled={busy}>
        {busy ? t.checkout.paying : props.label}
      </Button>
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}

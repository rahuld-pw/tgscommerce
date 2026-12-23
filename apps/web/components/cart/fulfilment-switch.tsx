import type { CartView } from '@gk/core';
import { switchFulfilmentAction } from '@/app/actions/cart';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

/**
 * Store pickup comes first (D-125). This card offers the other way for the whole cart:
 * "Get it delivered instead" with the delivery fee to pay, or "Collect from the store" with
 * what it saves. Totals come from the server's re-quote (`CartView.switchOptions`).
 */
export function FulfilmentSwitch({ view }: { view: CartView }) {
  const { toDelivery, toPickup } = view.switchOptions;
  const now = view.quote?.totals.shippingPaise ?? 0;
  if (!toDelivery && !toPickup) return null;
  const option = (
    to: 'pickup' | 'delivery',
    title: string,
    detail: string,
    button: string,
    tone: string,
  ) => (
    <form
      action={switchFulfilmentAction}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 text-sm shadow-sm ${tone}`}
      data-testid={`switch-${to}`}
    >
      <input type="hidden" name="to" value={to} />
      <div>
        <p className="font-semibold text-ink-900">{title}</p>
        <p className="text-ink-700">{detail}</p>
      </div>
      <button
        type="submit"
        className="h-9 rounded-full bg-ink-900 px-4 font-medium text-white hover:bg-ink-700"
      >
        {button}
      </button>
    </form>
  );
  return (
    <div className="space-y-2">
      {toPickup &&
        option(
          'pickup',
          t.cart.switch.pickupTitle,
          now > toPickup.shippingPaise
            ? format(t.cart.switch.pickupSaves, {
                n: toPickup.lines,
                amount: formatInr(now - toPickup.shippingPaise),
              })
            : format(t.cart.switch.pickupFree, { n: toPickup.lines }),
          t.cart.switch.pickupButton,
          'border-brand-300 bg-gradient-to-br from-brand-50 to-white',
        )}
      {toDelivery &&
        option(
          'delivery',
          t.cart.switch.deliveryTitle,
          toDelivery.shippingPaise > now
            ? format(t.cart.switch.deliveryFee, {
                n: toDelivery.lines,
                amount: formatInr(toDelivery.shippingPaise - now),
              })
            : format(t.cart.switch.deliveryFree, { n: toDelivery.lines }),
          t.cart.switch.deliveryButton,
          'border-ink-300 bg-white',
        )}
    </div>
  );
}

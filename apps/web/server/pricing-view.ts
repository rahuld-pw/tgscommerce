import 'server-only';
import type { z } from 'zod';
import type { CartQuote } from '@gk/core';
import type { cartQuoteSchema } from '@gk/validators';
import { couponMessage } from '@/lib/pricing-format';

export type CartQuoteView = z.infer<typeof cartQuoteSchema>;

/** Public, JSON-safe shape of a server quote (REST and storefront). */
export function cartQuoteView(q: CartQuote): CartQuoteView {
  const byId = new Map(q.items.map((i) => [i.lineId, i]));
  return {
    lines: q.lines.map((l) => {
      const item = byId.get(l.lineId)!;
      const offer = l.offers[0];
      return {
        lineId: l.lineId,
        skuId: l.skuId,
        skuCode: item.skuCode,
        title: item.title,
        productName: item.productName,
        deselectedComponentIds: item.deselectedComponentIds,
        quantity: l.quantity,
        unitPricePaise: l.unitPricePaise,
        unitMrpPaise: l.unitMrpPaise,
        mrpPaise: l.mrpPaise,
        grossPaise: l.grossPaise,
        offerDiscountPaise: l.offerDiscountPaise,
        couponDiscountPaise: l.couponDiscountPaise,
        netPaise: l.netPaise,
        gstRateBp: l.gstRateBp,
        offer: offer ? { label: offer.label, endsAt: offer.endsAt?.toISOString() ?? null } : null,
      };
    }),
    coupon: q.coupon
      ? {
          code: q.coupon.code,
          type: q.coupon.type,
          discountPaise: q.coupon.discountPaise,
          shippingDiscountPaise: q.coupon.shippingDiscountPaise,
          replacedOffer: q.coupon.replacedOfferLineIds.length > 0,
        }
      : null,
    couponProblem: q.couponProblem
      ? {
          code: q.couponProblem.code,
          message: couponMessage(q.couponProblem),
          minOrderPaise: q.couponProblem.minOrderPaise ?? null,
          startsAt: q.couponProblem.startsAt?.toISOString() ?? null,
        }
      : null,
    totals: q.totals,
    pricedAt: q.pricedAt,
  };
}

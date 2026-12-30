import 'server-only';
import type { z } from 'zod';
import type { Address, CartView } from '@gk/core';
import type { addressSchema, cartSchema } from '@gk/validators';
import { t } from '@/lib/i18n';
import { cartQuoteView } from './pricing-view';
import { storage } from './services';

/** Public, JSON-safe cart (REST): availability reduced to what a client needs to choose. */
export function cartDto(v: CartView): z.infer<typeof cartSchema> {
  const s = storage();
  return {
    id: v.id,
    pincode: v.pincode,
    city: v.city,
    shipTogether: v.shipTogether,
    couponCode: v.couponCode,
    itemCount: v.itemCount,
    ready: v.ready,
    shipments: v.shipments,
    pickupStores: v.pickupStores,
    switchOptions: v.switchOptions,
    freeDelivery: v.freeDelivery,
    quote: v.quote ? cartQuoteView(v.quote) : null,
    lines: v.lines.map((l) => ({
      id: l.id,
      skuId: l.skuId,
      skuCode: l.skuCode,
      productName: l.productName,
      productSlug: l.productSlug,
      title: l.title,
      imageUrl: l.imageKey ? s.publicUrl(l.imageKey) : null,
      isKit: l.isKit,
      quantity: l.quantity,
      fulfilment: l.fulfilment,
      pickupLocationId: l.pickupLocationId,
      deselectedComponentIds: l.deselectedComponentIds,
      openBox: l.openBox,
      personalised: l.personalised,
      personalisation: l.personalisation,
      unitPricePaise: l.unitPricePaise,
      unitMrpPaise: l.unitMrpPaise,
      offerLabel: l.offerLabel,
      priceChange: l.priceChange,
      problem: l.problem,
      problemMessage: l.problem ? t.cart.problems[l.problem] : null,
      maxQuantity: l.maxQuantity,
      pickupOptions:
        l.availability?.pickupLocations.map((p) => ({
          locationId: p.locationId,
          name: p.schoolName ?? p.name,
          readyDate: p.ready.date,
        })) ?? [],
      delivery: l.availability?.bestDelivery
        ? {
            mode: l.availability.bestDelivery.mode,
            etaMinDays: l.availability.bestDelivery.etaMinDays,
            etaMaxDays: l.availability.bestDelivery.etaMaxDays,
          }
        : null,
    })),
  };
}

export function addressDto(a: Address): z.infer<typeof addressSchema> {
  return {
    id: a.id,
    label: a.label,
    name: a.name,
    phone: a.phone,
    line1: a.line1,
    line2: a.line2,
    landmark: a.landmark,
    city: a.city,
    state: a.state,
    pincode: a.pincode,
    isDefault: a.isDefault,
    lat: a.lat,
    lng: a.lng,
  };
}

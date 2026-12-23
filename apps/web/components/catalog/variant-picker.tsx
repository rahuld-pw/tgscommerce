'use client';

import { useMemo, useState } from 'react';
import type { ItemAvailability, SkuView } from '@gk/core';
import { t } from '@/lib/i18n';
import { AddToCart } from '@/components/cart/add-to-cart';
import { FulfilmentOptions } from './fulfilment-options';
import { Price } from './price';
import { StockAlertButton, type StockAlertProps } from './stock-alert-button';

type Props = {
  skus: SkuView[];
  optionAxes: Record<string, string[]>;
  availability: Record<string, ItemAvailability>;
  pincode: string | null;
  initialSkuId?: string;
  preferPickup?: boolean;
  /** Back-in-stock alerts (D-168), on the product page. */
  alerts?: StockAlertProps;
};

const label = (axis: string) => axis.charAt(0).toUpperCase() + axis.slice(1);

/** Option buttons per axis (size, colour…) → the matching SKU's price and fulfilment options. */
export function VariantPicker({
  skus,
  optionAxes,
  availability,
  pincode,
  initialSkuId,
  preferPickup,
  alerts,
}: Props) {
  const initial =
    skus.find((s) => s.id === initialSkuId) ??
    skus.find((s) => availability[s.id]?.serviceable) ??
    skus[0]!;
  const [selected, setSelected] = useState<Record<string, string>>(initial.options);
  const axes = Object.entries(optionAxes);

  const sku = useMemo(
    () => skus.find((s) => axes.every(([a]) => s.options[a] === selected[a])) ?? null,
    [skus, axes, selected],
  );

  /** Would choosing value v on axis a (keeping other choices) give a SKU available here? */
  const reachable = (a: string, v: string) => {
    const match = skus.find(
      (s) => s.options[a] === v && axes.every(([b]) => b === a || s.options[b] === selected[b]),
    );
    if (!match) return 'none' as const;
    return !pincode || availability[match.id]?.serviceable
      ? ('ok' as const)
      : ('unavailable' as const);
  };

  return (
    <div className="space-y-4">
      {sku ? (
        <Price pricePaise={sku.pricePaise} mrpPaise={sku.mrpPaise} offer={sku.offer} size="lg" />
      ) : null}
      <p className="text-xs text-ink-500">{t.catalog.inclGst}</p>
      {axes.map(([axis, values]) => (
        <fieldset key={axis}>
          <legend className="mb-2 text-sm font-medium">
            {label(axis)}: <span className="font-normal">{selected[axis]}</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {values.map((v) => {
              const state = reachable(axis, v);
              const active = selected[axis] === v;
              return (
                <button
                  key={v}
                  type="button"
                  aria-pressed={active}
                  disabled={state === 'none'}
                  onClick={() => setSelected((cur) => ({ ...cur, [axis]: v }))}
                  className={`min-w-12 rounded-md border px-3 py-2 text-sm ${active ? 'border-brand-600 bg-brand-50 font-medium text-brand-700' : 'border-ink-300'} ${state === 'unavailable' ? 'text-ink-500 line-through' : ''} disabled:opacity-40`}
                >
                  {v}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
      <section aria-labelledby="fulfil" className="space-y-2">
        <h2 id="fulfil" className="text-sm font-semibold">
          {t.catalog.howToGet}
        </h2>
        <FulfilmentOptions item={sku ? availability[sku.id] : undefined} pincode={pincode} />
      </section>
      <AddToCart
        preferPickup={preferPickup}
        key={sku?.id ?? 'none'}
        skuId={sku?.id ?? null}
        availability={sku ? availability[sku.id] : undefined}
        pincode={pincode}
        seenPricePaise={sku ? (sku.offer?.pricePaise ?? sku.pricePaise) : null}
      />
      {alerts && sku && pincode && availability[sku.id]?.reason === 'out_of_stock' && (
        <StockAlertButton key={sku.id} skuId={sku.id} pincode={pincode} {...alerts} />
      )}
    </div>
  );
}

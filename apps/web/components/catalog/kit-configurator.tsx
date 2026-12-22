'use client';

import { useEffect, useRef, useState } from 'react';
import type { ItemAvailability, KitComponentView, KitQuote } from '@gk/core';
import { AddToCart } from '@/components/cart/add-to-cart';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { FulfilmentOptions } from './fulfilment-options';
import { Price } from './price';

type Props = {
  slug: string;
  skuId: string;
  components: KitComponentView[];
  /** What a packed kit holds (it has no components). */
  contents?: string[];
  initial: Pick<KitQuote, 'pricePaise' | 'mrpPaise' | 'offer'>;
  initialAvailability: ItemAvailability | undefined;
  pincode: string | null;
  preferPickup?: boolean;
};

/**
 * Kit contents with optional items the customer can untick. Prices always come from the
 * server (/api/v1/kits/{slug}/quote); the client never computes money.
 */
export function KitConfigurator({
  slug,
  skuId,
  components,
  initial,
  initialAvailability,
  pincode,
  preferPickup,
  contents = [],
}: Props) {
  const [removed, setRemoved] = useState<string[]>([]);
  const [quote, setQuote] = useState<
    Pick<KitQuote, 'pricePaise' | 'mrpPaise' | 'deselectionCreditPaise' | 'offer'>
  >({ ...initial, deselectionCreditPaise: 0 });
  const [availability, setAvailability] = useState(initialAvailability);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setFailed(false);
    fetch(`/api/v1/kits/${encodeURIComponent(slug)}/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deselectedComponentIds: removed, ...(pincode ? { pincode } : {}) }),
      signal: ctrl.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const { quote: q } = (await r.json()) as { quote: KitQuote };
        setQuote(q);
        setAvailability(q.availability?.items[0]);
        setLoading(false);
      })
      .catch((e: unknown) => {
        if ((e as Error).name === 'AbortError') return;
        setFailed(true);
        setLoading(false);
      });
    return () => ctrl.abort();
  }, [removed, slug, pincode]);

  const toggle = (id: string) =>
    setRemoved((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const hasOptional = components.some((c) => c.optional);

  return (
    <div className="space-y-6">
      <div aria-live="polite" aria-busy={loading} className={loading ? 'opacity-60' : ''}>
        <p className="text-sm text-ink-500">{t.catalog.kitPrice}</p>
        <Price
          pricePaise={quote.pricePaise}
          mrpPaise={quote.mrpPaise}
          offer={quote.offer}
          size="lg"
        />
        <p className="text-xs text-ink-500">{t.catalog.inclGst}</p>
        {quote.deselectionCreditPaise > 0 && (
          <p className="text-sm text-ink-700" data-testid="kit-credit">
            {format(t.catalog.credit, { amount: formatInr(quote.deselectionCreditPaise) })}
          </p>
        )}
        {failed && <p className="text-sm text-danger">{t.common.error}</p>}
      </div>

      <section aria-labelledby="contents">
        <h2 id="contents" className="mb-1 font-semibold">
          {t.catalog.kitContents}
        </h2>
        {hasOptional && <p className="mb-2 text-sm text-ink-500">{t.catalog.removeHint}</p>}
        {components.length === 0 && (
          // A packed kit (D-124): sold as one boxed item, with a plain list of what is inside.
          <div data-testid="kit-packed">
            <p className="mb-2 text-sm text-ink-500">{t.catalog.packedKit}</p>
            {contents.length > 0 && (
              <ul className="divide-y divide-ink-100 rounded-md border border-ink-300">
                {contents.map((line, i) => (
                  <li key={i} className="flex items-center gap-3 p-3 text-sm">
                    <span aria-hidden className="w-4 text-center text-success">
                      ✓
                    </span>
                    <span className="flex-1">{line}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <ul
          hidden={components.length === 0}
          className="divide-y divide-ink-100 rounded-md border border-ink-300"
        >
          {components.map((c) => {
            const included = !removed.includes(c.componentSkuId);
            const id = `kc-${c.componentSkuId}`;
            return (
              <li key={c.componentSkuId} className="flex items-center gap-3 p-3 text-sm">
                {c.optional ? (
                  <input
                    id={id}
                    type="checkbox"
                    checked={included}
                    onChange={() => toggle(c.componentSkuId)}
                    className="h-4 w-4"
                  />
                ) : (
                  <span aria-hidden className="w-4 text-center text-success">
                    ✓
                  </span>
                )}
                <label
                  htmlFor={c.optional ? id : undefined}
                  className={`flex-1 ${included ? '' : 'text-ink-500 line-through'}`}
                >
                  {c.productName}
                  {c.skuTitle && c.skuTitle !== 'Standard' ? ` (${c.skuTitle})` : ''}{' '}
                  <span className="text-ink-500">{format(t.catalog.qty, { n: c.quantity })}</span>
                  {c.optional && (
                    <span className="ml-2 rounded bg-ink-100 px-1.5 text-xs text-ink-700">
                      {t.catalog.optional}
                    </span>
                  )}
                </label>
                <span className="text-ink-700">{formatInr(c.unitPricePaise * c.quantity)}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="kit-fulfil" className="space-y-2">
        <h2 id="kit-fulfil" className="text-sm font-semibold">
          {t.catalog.howToGet}
        </h2>
        <FulfilmentOptions item={availability} pincode={pincode} />
      </section>
      <AddToCart
        preferPickup={preferPickup}
        key={removed.join(',')}
        skuId={skuId}
        availability={availability}
        pincode={pincode}
        deselected={removed}
        seenPricePaise={quote.offer?.pricePaise ?? quote.pricePaise}
        disabled={loading || failed}
      />
    </div>
  );
}

'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { CounterItem, CounterSaleResult } from '@gk/core';
import { Button, Input, Label } from '@gk/ui';
import {
  type CounterBill,
  counterLookupAction,
  counterQuoteAction,
  counterSaleAction,
} from '@/app/actions/counter';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

const C = t.counter;
const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '')
    : `${Date.now()}${Math.random().toString(36).slice(2)}`;

type Line = { skuId: string; quantity: number };

/**
 * The counter screen (D-173). The basket only holds item ids and quantities; every change asks
 * the server for the bill, and the sale is priced again on the server when it is saved.
 */
export function CounterScreen({ locationId }: { locationId: string }) {
  const router = useRouter();
  const scanRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<CounterItem[] | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [priced, setBill] = useState<CounterBill | null>(null);
  // An empty basket has no bill (derived, so the effect below never clears state itself).
  const [method, setMethod] = useState<'cash' | 'upi'>('cash');
  const [tendered, setTendered] = useState('');
  const [reference, setReference] = useState('');
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<CounterSaleResult | null>(null);
  const [key, setKey] = useState(newKey);
  const bill = lines.length ? priced : null;
  const [searching, startSearch] = useTransition();
  const [saving, startSave] = useTransition();

  // Re-price on every basket change.
  useEffect(() => {
    if (!lines.length) return;
    let live = true;
    void counterQuoteAction(locationId, lines).then((r) => {
      if (!live) return;
      if (r.ok) {
        setBill(r.value);
        setError(null);
      } else setError(r.message);
    });
    return () => {
      live = false;
    };
  }, [lines, locationId]);

  const add = (skuId: string) => {
    setLines((cur) => {
      const at = cur.findIndex((l) => l.skuId === skuId);
      if (at < 0) return [...cur, { skuId, quantity: 1 }];
      return cur.map((l, i) => (i === at ? { ...l, quantity: Math.min(99, l.quantity + 1) } : l));
    });
    setDone(null);
  };
  const setQty = (skuId: string, q: number) =>
    setLines((cur) =>
      q <= 0
        ? cur.filter((l) => l.skuId !== skuId)
        : cur.map((l) => (l.skuId === skuId ? { ...l, quantity: Math.min(99, q) } : l)),
    );

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    startSearch(async () => {
      const r = await counterLookupAction(locationId, q);
      if (!r.ok) {
        setError(r.message);
        return;
      }
      // A scanner hit (one exact match) goes straight into the bill.
      const exact = r.value.filter(
        (i) =>
          i.skuCode.toLowerCase() === q.toLowerCase() ||
          (i.barcode ?? '').toLowerCase() === q.toLowerCase(),
      );
      if (exact.length === 1) {
        add(exact[0]!.skuId);
        setFound(null);
        setQuery('');
      } else setFound(r.value);
      scanRef.current?.focus();
    });
  };

  const totalPaise = bill?.totalPaise ?? 0;
  const tenderedPaise = tendered.trim() ? Math.round(Number(tendered) * 100) : null;
  const changePaise =
    method === 'cash' && tenderedPaise != null && Number.isFinite(tenderedPaise)
      ? tenderedPaise - totalPaise
      : null;
  const short = useMemo(() => new Set(bill?.short ?? []), [bill]);
  const canSave =
    !!bill &&
    lines.length > 0 &&
    short.size === 0 &&
    !saving &&
    (method === 'cash' ? changePaise == null || changePaise >= 0 : reference.trim().length >= 4);

  const complete = () =>
    startSave(async () => {
      if (!bill) return;
      const r = await counterSaleAction(locationId, {
        lines,
        method,
        reference: method === 'upi' ? reference.trim() : null,
        tenderedPaise: method === 'cash' ? tenderedPaise : null,
        phone: phone.trim() || null,
        name: name.trim() || null,
        expectedTotalPaise: bill.totalPaise,
        key,
      });
      if (!r.ok) {
        setError(r.message);
        return;
      }
      setDone(r.value);
      setError(null);
      router.refresh();
    });

  const reset = () => {
    setLines([]);
    setBill(null);
    setTendered('');
    setReference('');
    setPhone('');
    setName('');
    setFound(null);
    setDone(null);
    setError(null);
    setKey(newKey());
    scanRef.current?.focus();
  };

  if (done)
    return (
      <section
        className="space-y-4 rounded-2xl bg-white p-6 text-center shadow-soft ring-1 ring-ink-100"
        data-testid="counter-done"
      >
        <p className="text-xl font-semibold text-ink-900">
          {format(C.done, { orderNo: done.orderNo })}
        </p>
        <p className="text-3xl font-bold text-brand-700">{formatInr(done.totalPaise)}</p>
        {done.changePaise > 0 && (
          <p className="text-lg font-semibold text-amber-700" data-testid="counter-change">
            {format(C.giveBack, { amount: formatInr(done.changePaise) })}
          </p>
        )}
        <div className="flex flex-wrap justify-center gap-3">
          <a
            href={`/api/v1/orders/${done.orderNo}/shipments/${done.shipmentId}/invoice`}
            target="_blank"
            rel="noreferrer"
            className="rounded-xl border border-ink-300 px-4 py-2 text-sm font-semibold"
          >
            {C.invoice}
          </a>
          <Button onClick={reset} autoFocus>
            {C.next}
          </Button>
        </div>
      </section>
    );

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
      <section className="space-y-4">
        <form onSubmit={search} className="space-y-1">
          <Label htmlFor="counter-scan">{C.scan}</Label>
          <div className="flex gap-2">
            <Input
              id="counter-scan"
              ref={scanRef}
              autoFocus
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              data-testid="counter-scan"
            />
            <Button type="submit" disabled={searching}>
              {C.find}
            </Button>
          </div>
          <p className="text-xs text-ink-500">{C.scanHint}</p>
        </form>
        {found && (
          <ul
            className="divide-y divide-ink-100 rounded-xl ring-1 ring-ink-100"
            data-testid="counter-found"
          >
            {found.length === 0 && (
              <li className="p-3 text-sm text-ink-500">{format(C.noMatch, { q: query })}</li>
            )}
            {found.map((i) => (
              <li key={i.skuId} className="flex items-center justify-between gap-3 p-3 text-sm">
                <span>
                  <span className="font-medium text-ink-900">{i.productName}</span>
                  <span className="text-ink-500">
                    {' '}
                    · {i.title} · {i.skuCode}
                  </span>
                  <span className="block text-xs text-ink-500">
                    {formatInr(i.pricePaise)} ·{' '}
                    {i.free > 0 ? format(C.free, { n: i.free }) : C.noneFree}
                  </span>
                </span>
                <Button size="sm" disabled={i.free <= 0} onClick={() => add(i.skuId)}>
                  {C.add}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div
          className="rounded-2xl bg-white shadow-soft ring-1 ring-ink-100"
          data-testid="counter-bill"
        >
          <h2 className="border-b border-ink-100 px-4 py-3 font-semibold">{C.bill}</h2>
          {!lines.length && <p className="p-4 text-sm text-ink-500">{C.empty}</p>}
          <ul className="divide-y divide-ink-100">
            {(bill?.lines ?? []).map((l) => (
              <li
                key={l.skuId}
                className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm"
                data-testid="counter-line"
              >
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-ink-900">{l.productName}</span>
                  <span className="text-ink-500"> · {l.title}</span>
                  <span className="block text-xs text-ink-500">
                    {formatInr(l.unitPricePaise)}
                    {l.unitMrpPaise > l.unitPricePaise && (
                      <s className="ml-1">{formatInr(l.unitMrpPaise)}</s>
                    )}
                    {l.offerLabel && <span className="ml-1 text-brand-700">{l.offerLabel}</span>}
                  </span>
                  {short.has(l.skuId) && (
                    <span className="block text-xs font-semibold text-red-700">
                      {format(C.short, { n: l.free })}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={C.less}
                    onClick={() => setQty(l.skuId, l.quantity - 1)}
                  >
                    −
                  </Button>
                  <span className="w-8 text-center font-semibold" data-testid="counter-qty">
                    {l.quantity}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label={C.more}
                    onClick={() => setQty(l.skuId, l.quantity + 1)}
                  >
                    +
                  </Button>
                </span>
                <span className="w-24 text-right font-semibold">{formatInr(l.netPaise)}</span>
                <button
                  type="button"
                  className="text-xs text-ink-500 underline"
                  onClick={() => setQty(l.skuId, 0)}
                >
                  {C.remove}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <aside className="space-y-4 rounded-2xl bg-white p-4 shadow-soft ring-1 ring-ink-100">
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-ink-500">{C.total}</span>
          <span className="text-3xl font-bold text-ink-900" data-testid="counter-total">
            {formatInr(totalPaise)}
          </span>
        </div>
        {bill && (
          <p className="text-xs text-ink-500">
            {format(C.gstIncl, { amount: formatInr(bill.taxPaise) })}
            {bill.offerDiscountPaise > 0 &&
              ` · ${format(C.saved, { amount: formatInr(bill.offerDiscountPaise) })}`}
          </p>
        )}
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{C.pay}</legend>
          <div className="flex gap-2">
            {(['cash', 'upi'] as const).map((m) => (
              <label
                key={m}
                className={`flex-1 cursor-pointer rounded-xl border px-3 py-2 text-center text-sm font-semibold ${method === m ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-ink-300'}`}
              >
                <input
                  type="radio"
                  name="counter-method"
                  value={m}
                  checked={method === m}
                  onChange={() => setMethod(m)}
                  className="sr-only"
                />
                {m === 'cash' ? C.cash : C.upi}
              </label>
            ))}
          </div>
          {method === 'cash' ? (
            <div className="space-y-1">
              <Label htmlFor="counter-tendered">{C.tendered}</Label>
              <Input
                id="counter-tendered"
                inputMode="decimal"
                value={tendered}
                onChange={(e) => setTendered(e.target.value.replace(/[^\d.]/g, ''))}
              />
              {changePaise != null && changePaise >= 0 && (
                <p className="text-sm font-semibold text-amber-700">
                  {format(C.change, { amount: formatInr(changePaise) })}
                </p>
              )}
              {changePaise != null && changePaise < 0 && (
                <p className="text-sm text-red-700">{C.cashShort}</p>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {bill?.upiQr ? (
                <div className="flex items-center gap-3">
                  <span
                    className="block size-36 shrink-0"
                    data-testid="counter-upi-qr"
                    // Server-built SVG from the qrcode package (no user text inside).
                    dangerouslySetInnerHTML={{ __html: bill.upiQr }}
                  />
                  <p className="text-sm">{format(C.upiScan, { amount: formatInr(totalPaise) })}</p>
                </div>
              ) : (
                <p className="text-xs text-ink-500">{C.upiMissing}</p>
              )}
              <Label htmlFor="counter-ref">{C.upiRef}</Label>
              <Input
                id="counter-ref"
                autoComplete="off"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>
          )}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{C.customer}</legend>
          <Label htmlFor="counter-phone">{C.phone}</Label>
          <Input
            id="counter-phone"
            inputMode="tel"
            autoComplete="off"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <Label htmlFor="counter-name">{C.name}</Label>
          <Input
            id="counter-name"
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <p className="text-xs text-ink-500">{C.phoneHint}</p>
        </fieldset>
        {error && (
          <p className="text-sm text-red-700" role="alert" data-testid="counter-error">
            {error}
          </p>
        )}
        <Button
          className="w-full"
          size="lg"
          disabled={!canSave}
          onClick={complete}
          data-testid="counter-complete"
        >
          {saving ? C.completing : format(C.complete, { amount: formatInr(totalPaise) })}
        </Button>
      </aside>
    </div>
  );
}

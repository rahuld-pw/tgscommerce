'use client';

import Image from 'next/image';
import Link from 'next/link';
import type { Route } from 'next';
import { useActionState, useEffect, useMemo, useState } from 'react';
import { Button } from '@gk/ui';
import { addBooklistAction, type GrowthState, preorderAction } from '@/app/actions/growth';
import { openCartDrawer } from '@/components/cart/cart-drawer';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

const B = t.growth.booklists;

export interface PickerLine {
  skuId: string;
  name: string;
  title: string;
  slug: string;
  isKit: boolean;
  imageUrl: string | null;
  quantity: number;
  optional: boolean;
  note: string | null;
  pricePaise: number;
  mrpPaise: number;
  offerLabel: string | null;
  available: boolean | null;
}

/** Tick what you need, see the total, add it all in one tap or pre-order it (D-128). */
export function BooklistPicker({
  booklistId,
  lines,
  preorderOpen,
  signedIn,
  hasLocation,
  children,
  shareText,
  personalised,
}: {
  booklistId: string;
  lines: PickerLine[];
  preorderOpen: boolean;
  signedIn: boolean;
  hasLocation: boolean;
  children: { id: string; label: string }[];
  /** WhatsApp message with the list link (and the shopper's invite code when signed in). */
  shareText: string;
  /** The list has items that take a name (labels, covers). */
  personalised: boolean;
}) {
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(lines.filter((l) => !l.optional && l.available !== false).map((l) => l.skuId)),
  );
  const [addState, addAction, adding] = useActionState<GrowthState, FormData>(
    addBooklistAction.bind(null, booklistId),
    null,
  );
  const [preState, preAction, preordering] = useActionState<GrowthState, FormData>(
    preorderAction.bind(null, booklistId),
    null,
  );
  useEffect(() => {
    if (addState?.ok) openCartDrawer();
  }, [addState]);
  const total = useMemo(
    () => lines.reduce((s, l) => (picked.has(l.skuId) ? s + l.pricePaise * l.quantity : s), 0),
    [lines, picked],
  );
  const mrp = useMemo(
    () => lines.reduce((s, l) => (picked.has(l.skuId) ? s + l.mrpPaise * l.quantity : s), 0),
    [lines, picked],
  );
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allPicked = picked.size === lines.length;
  const hidden = [...picked].map((id) => <input key={id} type="hidden" name="skuId" value={id} />);
  const state = addState ?? preState;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <section aria-label={B.items} className="min-w-0">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{B.items}</h2>
          <button
            type="button"
            className="text-sm font-medium text-brand-700 hover:underline"
            onClick={() => setPicked(allPicked ? new Set() : new Set(lines.map((l) => l.skuId)))}
          >
            {allPicked ? '—' : B.selectAll}
          </button>
        </div>
        <ul className="space-y-2" data-testid="booklist-lines">
          {lines.map((l) => {
            const on = picked.has(l.skuId);
            return (
              <li key={l.skuId}>
                <label
                  className={`flex cursor-pointer items-center gap-3 rounded-2xl border bg-white p-3 transition ${
                    on
                      ? 'border-brand-500 shadow-sm ring-1 ring-brand-500/40'
                      : 'border-ink-200 hover:border-brand-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => toggle(l.skuId)}
                    className="size-5 shrink-0 accent-brand-700"
                    aria-label={l.name}
                  />
                  <span className="relative size-14 shrink-0 overflow-hidden rounded-xl bg-ink-100">
                    {l.imageUrl && (
                      <Image src={l.imageUrl} alt="" fill sizes="56px" className="object-cover" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2">
                      <Link
                        href={(l.isKit ? `/kits/${l.slug}` : `/p/${l.slug}`) as Route}
                        className="truncate font-medium hover:text-brand-700"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {l.name}
                      </Link>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          l.optional ? 'bg-ink-100 text-ink-700' : 'bg-brand-50 text-brand-700'
                        }`}
                      >
                        {l.optional ? B.optional : B.required}
                      </span>
                    </span>
                    <span className="block truncate text-xs text-ink-500">
                      {l.title}
                      {l.note ? ` · ${l.note}` : ''}
                    </span>
                    {l.available === false && (
                      <span className="block text-xs font-medium text-warning">
                        {B.unavailable}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-semibold tabular-nums">
                      {formatInr(l.pricePaise * l.quantity)}
                    </span>
                    <span className="block text-xs text-ink-500 tabular-nums">
                      {l.quantity > 1 ? `${l.quantity} × ${formatInr(l.pricePaise)}` : ''}
                      {l.mrpPaise > l.pricePaise && (
                        <s className="ml-1">{formatInr(l.mrpPaise * l.quantity)}</s>
                      )}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </section>
      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="space-y-4 rounded-3xl bg-white p-5 shadow-lg ring-1 ring-ink-200">
          <div>
            <p className="text-sm text-ink-500">
              {picked.size} / {lines.length} {B.items.toLowerCase()}
            </p>
            <p className="text-3xl font-bold tabular-nums" data-testid="booklist-total">
              {formatInr(total)}
            </p>
            {mrp > total && (
              <p className="text-sm font-medium text-success">
                {format(t.catalog.youSave, { amount: formatInr(mrp - total) })}
              </p>
            )}
          </div>
          {!hasLocation && <p className="text-sm text-warning">{B.chooseLocation}</p>}
          <form action={addAction} className="space-y-3">
            {hidden}
            {personalised && (
              <label className="block text-sm">
                <span className="mb-1 block font-medium">{B.labelName}</span>
                <input
                  name="personalisation"
                  maxLength={60}
                  placeholder={t.growth.personalise.placeholder}
                  defaultValue={children[0]?.label ?? ''}
                  className="h-10 w-full rounded-xl border border-ink-300 px-3"
                />
                <span className="mt-1 block text-xs text-ink-500">{B.labelNameHint}</span>
              </label>
            )}
            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={adding || picked.size === 0 || !hasLocation}
              data-testid="booklist-add"
            >
              {B.addSelected}
            </Button>
          </form>
          {preorderOpen && (
            <form action={preAction} className="space-y-2 border-t border-ink-100 pt-4">
              {hidden}
              <p className="text-sm font-semibold">{B.preorder}</p>
              <p className="text-xs text-ink-500">{B.preorderHint}</p>
              {signedIn && children.length > 0 && (
                <label className="block text-sm">
                  <span className="mb-1 block text-ink-700">{B.forChild}</span>
                  <select
                    name="studentId"
                    className="h-10 w-full rounded-xl border border-ink-300 px-2"
                  >
                    {children.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                    <option value="">{B.noChild}</option>
                  </select>
                </label>
              )}
              {signedIn ? (
                <Button
                  type="submit"
                  variant="secondary"
                  className="w-full"
                  disabled={preordering || picked.size === 0}
                  data-testid="booklist-preorder"
                >
                  {B.preorder}
                </Button>
              ) : (
                <Link
                  href={`/login?next=/booklists/${booklistId}` as Route}
                  className="block rounded-xl border border-ink-300 py-2 text-center text-sm font-medium hover:border-brand-500"
                >
                  {t.nav.login}
                </Link>
              )}
            </form>
          )}
          {state && (
            <p
              role="status"
              data-testid="booklist-status"
              className={`text-sm ${state.ok ? 'text-success' : 'text-danger'}`}
            >
              {state.message}
            </p>
          )}
          <a
            href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-xl bg-[#25D366] py-2.5 text-sm font-semibold text-white shadow-sm transition hover:brightness-95"
          >
            {B.share}
          </a>
        </div>
      </aside>
    </div>
  );
}

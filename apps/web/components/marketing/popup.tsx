'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { CheckIcon, CloseIcon, CopyIcon } from '../icons';

export interface PopupData {
  id: string;
  version: string;
  title: string;
  body: string | null;
  imageUrl: string | null;
  ctaLabel: string | null;
  link: string | null;
  couponCode: string | null;
  theme: string;
  trigger: 'load' | 'delay' | 'scroll' | 'exit';
  delaySeconds: number;
  frequency: 'once' | 'daily' | 'session' | 'always';
  pages: 'home' | 'shop' | 'all';
  product: {
    name: string;
    href: string;
    imageUrl: string | null;
    emoji: string;
    price: string;
    mrp: string | null;
  } | null;
}

type Labels = {
  close: string;
  copy: string;
  copied: string;
  useCode: string;
  noThanks: string;
  viewProduct: string;
  sponsored: string;
};

/** Pages where marketing pop-ups never appear (buying, account and staff flows). */
const QUIET = /^\/(admin|store|agent|cart|checkout|orders|account|login|auth|privacy|terms)(\/|$)/;

const key = (p: PopupData) => `gk_popup:${p.id}:${p.version}`;
const istDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

function capped(p: PopupData): boolean {
  try {
    if (p.frequency === 'always') return false;
    if (p.frequency === 'session') return sessionStorage.getItem(key(p)) !== null;
    const v = localStorage.getItem(key(p));
    return p.frequency === 'once' ? v !== null : v === istDay();
  } catch {
    return false; // storage blocked: behave like "every visit"
  }
}

function markSeen(p: PopupData) {
  try {
    if (p.frequency === 'session') sessionStorage.setItem(key(p), '1');
    else if (p.frequency !== 'always') localStorage.setItem(key(p), istDay());
  } catch {
    /* storage blocked */
  }
}

const noop = () => () => {};
const useMounted = () =>
  useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );

/** Shows at most one marketing pop-up per page view, by its trigger and frequency cap. */
export function MarketingPopup({ popups, labels }: { popups: PopupData[]; labels: Labels }) {
  const pathname = usePathname();
  const mounted = useMounted();
  const [shown, setShown] = useState<PopupData | null>(null);
  const [copied, setCopied] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (QUIET.test(pathname)) return;
    const kind = pathname === '/' ? 'home' : 'shop';
    const p = popups.find((x) => (x.pages === 'all' || x.pages === kind) && !capped(x));
    if (!p) return;
    let done = false;
    const show = () => {
      if (done) return;
      done = true;
      cleanup();
      markSeen(p);
      setCopied(false);
      setShown(p);
    };
    const timers: number[] = [];
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (max <= 0 || window.scrollY / max >= 0.4) show();
    };
    const onLeave = (e: MouseEvent) => {
      if (!e.relatedTarget && e.clientY <= 0) show();
    };
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    if (p.trigger === 'load') timers.push(window.setTimeout(show, 800));
    else if (p.trigger === 'delay') timers.push(window.setTimeout(show, p.delaySeconds * 1000));
    else if (p.trigger === 'scroll') window.addEventListener('scroll', onScroll, { passive: true });
    else if (coarse)
      // No exit intent on touch screens: fall back to a delay.
      timers.push(window.setTimeout(show, Math.max(p.delaySeconds, 8) * 1000));
    else document.addEventListener('mouseout', onLeave);
    function cleanup() {
      timers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('mouseout', onLeave);
    }
    return () => {
      done = true;
      cleanup();
    };
  }, [pathname, popups]);

  useEffect(() => {
    if (!shown) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setShown(null);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [shown]);

  if (!mounted || !shown) return null;
  const p = shown;
  const close = () => setShown(null);
  const copy = async () => {
    if (!p.couponCode) return;
    try {
      await navigator.clipboard.writeText(p.couponCode);
      setCopied(true);
    } catch {
      /* clipboard blocked: the code is still visible */
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center p-0 sm:items-center sm:p-4">
      <button
        type="button"
        aria-label={labels.close}
        tabIndex={-1}
        onClick={close}
        className="absolute inset-0 bg-ink-900/55 backdrop-blur-sm"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gk-popup-title"
        className="relative w-full max-w-md animate-rise overflow-hidden rounded-t-[28px] bg-white shadow-2xl sm:rounded-[28px]"
        data-testid="marketing-popup"
      >
        <div className={`gk-theme-${p.theme} relative h-36 sm:h-40`}>
          {p.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded banner
            <img src={p.imageUrl} alt="" className="absolute inset-0 size-full object-cover" />
          )}
          {!p.imageUrl && (
            <>
              <span
                aria-hidden="true"
                className="absolute -top-10 -right-8 size-40 rounded-full bg-white/20 blur-xl"
              />
              <span
                aria-hidden="true"
                className="absolute -bottom-12 left-6 size-32 rounded-full bg-black/10 blur-2xl"
              />
              <span
                aria-hidden="true"
                className="absolute inset-0 grid place-items-center text-6xl drop-shadow"
              >
                🎉
              </span>
            </>
          )}
          <button
            ref={closeRef}
            type="button"
            onClick={close}
            aria-label={labels.close}
            className="absolute top-3 right-3 grid size-9 place-items-center rounded-full bg-white/90 text-ink-900 shadow-md hover:bg-white"
          >
            <CloseIcon className="size-5" />
          </button>
        </div>
        <div className="space-y-4 p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <h2
            id="gk-popup-title"
            className="font-display text-2xl leading-tight font-extrabold text-ink-900"
          >
            {p.title}
          </h2>
          {p.body && <p className="text-sm whitespace-pre-line text-ink-700">{p.body}</p>}
          {p.couponCode && (
            <div className="flex items-center gap-2 rounded-2xl border-2 border-dashed border-brand-300 bg-brand-50 p-2 pl-4">
              <span className="text-xs font-semibold text-brand-800">{labels.useCode}</span>
              <code
                className="flex-1 font-mono text-lg font-bold tracking-wider text-ink-900"
                data-testid="popup-coupon"
              >
                {p.couponCode}
              </code>
              <button
                type="button"
                onClick={copy}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-3 text-sm font-semibold text-brand-800 shadow-sm ring-1 ring-brand-200 hover:bg-brand-100"
              >
                {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
                {copied ? labels.copied : labels.copy}
              </button>
            </div>
          )}
          {p.product && (
            <Link
              href={p.product.href as Route}
              onClick={close}
              className="flex items-center gap-3 rounded-2xl border border-ink-300/70 p-2.5 hover:border-brand-300"
            >
              <span className="relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl bg-gradient-to-br from-accent-50 to-accent-100 text-3xl">
                {p.product.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- small product thumbnail
                  <img
                    src={p.product.imageUrl}
                    alt=""
                    className="absolute inset-0 size-full object-cover"
                  />
                ) : (
                  <span aria-hidden="true">{p.product.emoji}</span>
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[10px] font-bold tracking-wider text-ink-500 uppercase">
                  {labels.sponsored}
                </span>
                <span className="line-clamp-2 text-sm font-semibold text-ink-900">
                  {p.product.name}
                </span>
                <span className="text-sm font-bold text-ink-900">
                  {p.product.price}
                  {p.product.mrp && (
                    <s className="ml-1.5 text-xs font-normal text-ink-500">{p.product.mrp}</s>
                  )}
                </span>
              </span>
            </Link>
          )}
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            {p.ctaLabel && p.link && (
              <Link
                href={p.link as Route}
                onClick={close}
                className="inline-flex h-12 flex-1 items-center justify-center rounded-full bg-brand-600 px-6 font-semibold text-white shadow-[var(--shadow-lift)] hover:bg-brand-700"
              >
                {p.ctaLabel}
              </Link>
            )}
            <button
              type="button"
              onClick={close}
              className="inline-flex h-12 items-center justify-center rounded-full px-5 text-sm font-semibold text-ink-500 hover:bg-ink-100 hover:text-ink-900"
            >
              {labels.noThanks}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

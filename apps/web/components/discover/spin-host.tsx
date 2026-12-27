'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { PrizeView } from '@gk/core';
import { spinAction, spinStatusAction } from '@/app/actions/discover';
import { CloseIcon } from '@/components/icons';
import { confetti } from '@/lib/fx';
import { t } from '@/lib/i18n';
import { PrizeCode } from './prize-code';

const P = t.discover.prizes;
const SEEN_KEY = 'gk_spin_seen';
const QUIET = /^\/(admin|store|agent|partner|cart|checkout|account|login|signup|staff|pay|orders)/;
const COLORS = [
  '#ea7a12',
  '#6366f1',
  '#10b981',
  '#f43f5e',
  '#0ea5e9',
  '#f59e0b',
  '#8b5cf6',
  '#14b8a6',
];

/**
 * Spin-the-wheel pop-up (D-187), when admins turn it on: once every few days on shop pages,
 * one spin per customer. The server picks the prize; the wheel only shows where it landed.
 */
export function SpinHost() {
  const pathname = usePathname();
  const [state, setState] = useState<Awaited<ReturnType<typeof spinStatusAction>> | null>(null);
  const [open, setOpen] = useState(false);
  const [angle, setAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [won, setWon] = useState<PrizeView | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const wheel = useRef<HTMLDivElement>(null);
  const pending = useRef<PrizeView | null>(null);

  useEffect(() => {
    if (QUIET.test(pathname)) return;
    const seen = Number(localStorage.getItem(SEEN_KEY) ?? 0);
    const force = new URLSearchParams(window.location.search).has('spin');
    if (!force && Date.now() - seen < 3 * 86_400_000) return;
    const h = window.setTimeout(
      () =>
        void spinStatusAction().then((s) => {
          if (!s.enabled || s.played) return;
          setState(s);
          setOpen(true);
          localStorage.setItem(SEEN_KEY, String(Date.now()));
        }),
      force ? 300 : 8000,
    );
    return () => window.clearTimeout(h);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !spinning && setOpen(false);
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [open, spinning]);

  if (!open || !state) return null;
  const n = state.segments.length;
  const seg = 360 / n;
  const reduced =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const spin = async () => {
    setSpinning(true);
    setMsg(null);
    const r = await spinAction();
    if (!r.ok) {
      setSpinning(false);
      setMsg(r.message);
      return;
    }
    pending.current = r.prize;
    const i = r.index ?? 0;
    // Land the middle of segment i under the pointer at the top.
    const target = 360 * 6 + (360 - (i * seg + seg / 2));
    setAngle(target);
    if (reduced) land();
  };
  const land = () => {
    setSpinning(false);
    setWon(pending.current);
    if (pending.current?.kind !== 'none') confetti(wheel.current, 40);
  };

  // Conic background: one colour per prize.
  const conic = `conic-gradient(${state.segments
    .map((_, i) => `${COLORS[i % COLORS.length]} ${i * seg}deg ${(i + 1) * seg}deg`)
    .join(', ')})`;

  return (
    <div
      className="fixed inset-0 z-[80] grid place-items-center bg-ink-900/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spin-title"
      data-testid="spin-wheel"
    >
      <div className="relative w-full max-w-sm animate-rise rounded-[28px] bg-white p-6 text-center shadow-2xl">
        <button
          type="button"
          onClick={() => !spinning && setOpen(false)}
          aria-label={P.close}
          className="absolute top-3 right-3 grid size-9 place-items-center rounded-full text-ink-500 hover:bg-ink-100"
        >
          <CloseIcon className="size-5" />
        </button>
        <h2 id="spin-title" className="font-display text-2xl font-extrabold text-ink-900">
          🎡 {P.spinTitle}
        </h2>
        <p className="mt-1 text-sm text-ink-500">{P.spinIntro}</p>
        <div className="relative mx-auto mt-5 size-64" ref={wheel}>
          <span
            aria-hidden
            className="absolute -top-1 left-1/2 z-10 size-0 -translate-x-1/2 border-x-[12px] border-t-[22px] border-x-transparent border-t-ink-900 drop-shadow"
          />
          <div
            className="size-full rounded-full shadow-[0_0_0_8px_#fff,0_0_0_11px_#fed7aa,0_20px_40px_-10px_rgb(180_83_9/0.5)]"
            style={{
              background: conic,
              transform: `rotate(${angle}deg)`,
              transition: reduced ? 'none' : 'transform 4.6s cubic-bezier(0.17, 0.67, 0.12, 1)',
            }}
            onTransitionEnd={land}
          >
            {state.segments.map((label, i) => (
              <span
                key={i}
                className="absolute top-1/2 left-1/2 block w-1/2 origin-left -translate-y-1/2 pr-4 text-right text-[11px] font-extrabold text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.35)]"
                style={{ transform: `rotate(${i * seg + seg / 2 - 90}deg)` }}
              >
                {label}
              </span>
            ))}
          </div>
          <span
            aria-hidden
            className="absolute top-1/2 left-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-2xl shadow-lg ring-4 ring-brand-200"
          >
            🎁
          </span>
        </div>
        <div className="mt-5 min-h-24" aria-live="polite">
          {won ? (
            <PrizeCode prize={won} />
          ) : !state.signedIn ? (
            <Link
              href={`/login?next=${encodeURIComponent(`${pathname}?spin=1`)}` as Route}
              className="inline-flex h-12 items-center rounded-2xl bg-brand-600 px-6 font-bold text-white hover:bg-brand-700"
            >
              {P.spinLogin}
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => void spin()}
              disabled={spinning}
              className="inline-flex h-12 items-center rounded-2xl bg-gradient-to-r from-brand-500 to-accent-600 px-8 font-bold text-white shadow-lg transition hover:-translate-y-0.5 disabled:opacity-70"
            >
              {spinning ? P.spinning : P.spinButton}
            </button>
          )}
          {msg && <p className="mt-2 text-sm text-danger">{msg}</p>}
        </div>
        {!won && !spinning && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="mt-2 text-sm text-ink-500 hover:underline"
          >
            {P.later}
          </button>
        )}
      </div>
    </div>
  );
}

'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { format, t } from '@/lib/i18n';

const S = t.season;

/** Back-to-school countdown (D-191): ticks down to 00:00 IST on the reopening day. */
export function SeasonBanner({
  name,
  message,
  path,
  startsOn,
  now,
}: {
  name: string;
  message: string;
  path: string;
  startsOn: string;
  now: string;
}) {
  const target = Date.parse(`${startsOn}T00:00:00+05:30`);
  const [at, setAt] = useState(() => Date.parse(now));
  useEffect(() => {
    setAt(Date.now());
    const id = setInterval(() => setAt(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, target - at);
  const parts = [
    [Math.floor(left / 86_400_000), S.units.days],
    [Math.floor(left / 3_600_000) % 24, S.units.hours],
    [Math.floor(left / 60_000) % 60, S.units.mins],
    [Math.floor(left / 1000) % 60, S.units.secs],
  ] as const;
  const date = new Date(target).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Kolkata',
  });
  return (
    <section
      data-testid="season-banner"
      aria-label={name}
      className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-indigo-600 via-brand-600 to-accent-600 p-5 text-white shadow-[var(--shadow-lift)] sm:p-7"
    >
      <span aria-hidden className="absolute -top-10 -left-10 text-[9rem] leading-none opacity-15">
        🎒
      </span>
      <span
        aria-hidden
        className="absolute -right-6 -bottom-12 text-[8rem] leading-none opacity-15"
      >
        📚
      </span>
      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="max-w-md">
          <p className="text-xs font-bold tracking-widest text-white/80 uppercase">{name}</p>
          <p className="mt-1 font-display text-2xl font-extrabold sm:text-3xl">
            {left === 0 ? S.today : format(S.daysTo, { n: parts[0][0] })}
          </p>
          <p className="mt-1 text-sm text-white/85">
            {format(S.until, { date })}
            {message ? ` · ${message}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2" aria-hidden suppressHydrationWarning>
          {parts.map(([n, unit]) => (
            <span
              key={unit}
              className="grid min-w-14 place-items-center rounded-2xl bg-white/15 px-2 py-2 ring-1 ring-white/25 backdrop-blur-sm"
            >
              <span
                className="font-display text-2xl font-extrabold tabular-nums"
                suppressHydrationWarning
              >
                {String(n).padStart(2, '0')}
              </span>
              <span className="text-[10px] font-semibold tracking-wide text-white/80 uppercase">
                {unit}
              </span>
            </span>
          ))}
        </div>
        <Link
          href={path as Route}
          className="inline-flex h-11 items-center justify-center rounded-xl bg-white px-5 font-bold text-brand-700 shadow-sm hover:bg-brand-50"
        >
          {S.cta}
        </Link>
      </div>
    </section>
  );
}

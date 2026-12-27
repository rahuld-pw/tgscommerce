import type { Metadata } from 'next';
import { loyaltySummary, myBirthdayTreats, myPrizes } from '@gk/core';
import Link from 'next/link';
import { PrizeCode } from '@/components/discover/prize-code';
import { Card, CardTitle } from '@gk/ui';
import { redeemPointsAction } from '@/app/actions/growth';
import { CopyLink } from '@/components/account/copy-link';
import { InlineForm } from '@/components/account/inline-form';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { requireUser } from '@/server/auth';
import { siteBrand } from '@/server/brand';
import { db } from '@/server/db';
import { env } from '@/server/env';

const R = t.growth.rewards;

export const metadata: Metadata = { title: R.title, robots: { index: false } };

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

/** Points, coupons from points and the invite link for school WhatsApp groups (D-131). */
export default async function RewardsPage() {
  const user = await requireUser('/account/rewards');
  const [r, brand, prizes, treats] = await Promise.all([
    loyaltySummary(db(), user.userId),
    siteBrand(),
    myPrizes(db(), user.userId),
    myBirthdayTreats(db(), user.userId),
  ]);
  const lv = r.level;
  const LEVEL_LOOK = {
    member: 'from-ink-100 to-white text-ink-900',
    silver: 'from-slate-200 via-slate-100 to-white text-ink-900',
    gold: 'from-amber-200 via-yellow-100 to-white text-ink-900',
  } as const;
  const span = lv.next
    ? lv.next.level === 'silver'
      ? lv.settings.silverPoints
      : lv.settings.goldPoints
    : 1;
  const pct = lv.next ? Math.min(100, Math.round((lv.earned12m / span) * 100)) : 100;
  const link = `${env().APP_URL}/r/${r.referralCode}`;
  const share = format(R.shareText, { shop: brand.name, link });
  const s = r.settings;
  return (
    <div className="grid gap-5 xl:grid-cols-2" data-testid="rewards">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 p-6 text-white shadow-lg xl:col-span-2">
        <div
          className="absolute -right-10 -top-10 size-48 rounded-full bg-white/15 blur-xl"
          aria-hidden
        />
        <p className="text-sm font-medium text-white/85">{R.balance}</p>
        <p
          className="mt-1 font-display text-5xl font-bold tabular-nums"
          data-testid="points-balance"
        >
          {r.balance}
        </p>
        <p className="mt-1 text-white/90">{format(R.worth, { amount: formatInr(r.valuePaise) })}</p>
        <p className="mt-3 text-sm text-white/85">
          {s.enabled ? format(R.earnRule, { pct: s.earnBp / 100 }) : R.off}
        </p>
      </section>
      <section
        className={`space-y-3 rounded-3xl bg-gradient-to-br p-6 shadow-[var(--shadow-card)] ring-1 ring-ink-300/50 ${LEVEL_LOOK[lv.level]}`}
        data-testid="loyalty-level"
      >
        <p className="text-sm font-medium text-ink-500">{R.level}</p>
        <p className="flex items-center gap-2 font-display text-3xl font-extrabold">
          <span aria-hidden>
            {lv.level === 'gold' ? '🥇' : lv.level === 'silver' ? '🥈' : '⭐'}
          </span>
          {R.levels[lv.level]}
        </p>
        {lv.bonusBp > 0 ? (
          <p className="font-semibold text-emerald-700">
            {format(R.levelBonus, { pct: lv.bonusBp / 100 })}
          </p>
        ) : null}
        <div
          className="h-2.5 overflow-hidden rounded-full bg-ink-300/40"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-brand-500 to-accent-500"
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className="text-sm text-ink-700">
          {lv.next
            ? format(R.levelNext, { points: lv.next.pointsToGo, level: R.levels[lv.next.level] })
            : R.levelTop}
        </p>
        <p className="text-xs text-ink-500">
          {format(R.levelRule, { silver: lv.settings.silverPoints, gold: lv.settings.goldPoints })}
        </p>
      </section>
      <Card className="space-y-3" data-testid="birthday-treats">
        <CardTitle>{R.birthdays}</CardTitle>
        {treats.length === 0 ? (
          <p className="text-sm text-ink-500">
            {R.birthdaysHint}{' '}
            <Link href="/account/children" className="font-semibold text-brand-700 hover:underline">
              {t.growth.children.add}
            </Link>
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {treats.map((b) => (
              <li
                key={`${b.childName}-${b.year}`}
                className="flex flex-wrap items-center justify-between gap-2"
              >
                <span>
                  🎂 {format(R.birthdayFor, { name: b.childName, year: b.year })} ·{' '}
                  {formatInr(b.valuePaise)}
                </span>
                {b.used ? (
                  <span className="text-ink-500">{R.used}</span>
                ) : b.code ? (
                  <span className="font-mono font-semibold">{b.code}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="space-y-3">
        <CardTitle>{R.redeem}</CardTitle>
        <p className="text-sm text-ink-500">{format(R.redeemHint, { min: s.minRedeem })}</p>
        {s.enabled && r.balance >= s.minRedeem ? (
          <InlineForm action={redeemPointsAction} submitLabel={R.redeemButton} testId="redeem-form">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">{R.points}</span>
              <input
                type="number"
                name="points"
                min={s.minRedeem}
                max={r.balance}
                step={1}
                defaultValue={r.balance}
                className="h-10 w-40 rounded-xl border border-ink-300 px-3"
              />
            </label>
          </InlineForm>
        ) : (
          <p className="text-sm text-ink-500">{R.empty}</p>
        )}
        {r.coupons.length > 0 && (
          <div className="border-t border-ink-100 pt-3">
            <p className="mb-2 text-sm font-semibold">{R.coupons}</p>
            <ul className="space-y-2">
              {r.coupons.map((c) => (
                <li
                  key={c.code}
                  className="flex items-center justify-between rounded-xl border-2 border-dashed border-amber-400 bg-amber-50 px-3 py-2"
                >
                  <span className="font-mono font-bold tracking-wider">{c.code}</span>
                  <span className="text-right text-sm">
                    <span className="block font-semibold">{formatInr(c.valuePaise)}</span>
                    {c.endsAt && (
                      <span className="block text-xs text-ink-500">
                        {format(R.validUntil, { date: day(c.endsAt) })}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
      <Card className="space-y-3">
        <CardTitle>{R.refer}</CardTitle>
        <p className="text-sm text-ink-500">
          {format(R.referHint, { referrer: s.referrerPoints, referee: s.refereePoints })}
        </p>
        <CopyLink value={link} />
        <a
          href={`https://wa.me/?text=${encodeURIComponent(share)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center rounded-xl bg-[#25D366] py-2.5 text-sm font-semibold text-white shadow-sm hover:brightness-95"
        >
          {R.shareWhatsApp}
        </a>
        <p className="text-xs text-ink-500">
          {format(R.joined, { n: r.referrals.joined, rewarded: r.referrals.rewarded })}
        </p>
      </Card>
      <Card className="xl:col-span-2">
        <CardTitle className="mb-3">{R.history}</CardTitle>
        {r.history.length === 0 ? (
          <p className="text-sm text-ink-500">{R.empty}</p>
        ) : (
          <ul className="divide-y divide-ink-100 text-sm">
            {r.history.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-3 py-2">
                <span>
                  <span className="block font-medium">
                    {R.kinds[h.kind as keyof typeof R.kinds] ?? h.kind}
                  </span>
                  <span className="block text-xs text-ink-500">
                    {day(h.createdAt)}
                    {h.orderNo ? ` · ${h.orderNo}` : ''}
                    {h.couponCode ? ` · ${h.couponCode}` : ''}
                  </span>
                </span>
                <span
                  className={`font-semibold tabular-nums ${h.points >= 0 ? 'text-success' : 'text-danger'}`}
                >
                  {h.points > 0 ? `+${h.points}` : h.points}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {prizes.length > 0 && (
        <Card className="xl:col-span-2" data-testid="my-prizes">
          <CardTitle>{t.discover.prizes.myPrizes}</CardTitle>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {prizes.map((p) => (
              <li
                key={p.code ?? p.label}
                className={`rounded-2xl bg-gradient-to-br from-amber-50 to-rose-50 p-4 ring-1 ring-amber-200 ${p.used ? 'opacity-60' : ''}`}
              >
                <PrizeCode prize={p} />
                {p.used && (
                  <p className="mt-2 text-center text-xs font-semibold text-ink-500">
                    {t.discover.admin.redeemed}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

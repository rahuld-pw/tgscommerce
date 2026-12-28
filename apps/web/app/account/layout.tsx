import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import type { AccountLink } from '@/components/account/account-icons';
import { AccountNav } from '@/components/account/account-nav';
import { format, t } from '@/lib/i18n';
import { currentUser } from '@/server/auth';

/** Private area: never indexed (D-137). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/**
 * Account shell (D-149): a profile banner, then the menu beside the page on wide screens.
 * Each page still calls `requireUser` itself, so a logged-out visitor is sent to log in.
 */
export default async function AccountLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  const G = t.growth;
  const links: AccountLink[] = [
    { href: '/account', label: t.nav.account, icon: 'home' },
    { href: '/account/orders', label: t.nav.orders, icon: 'orders' },
    { href: '/account/addresses', label: t.addresses.title, icon: 'addresses' },
    { href: '/account/rewards', label: G.rewards.title, icon: 'rewards' },
    { href: '/account/children', label: G.children.title, icon: 'children' },
    { href: '/account/preorders', label: G.preorders.title, icon: 'preorders' },
    { href: '/account/wishlist', label: t.wishlist.nav, icon: 'wishlist' },
    { href: '/account/bulk', label: t.bulk.mine, icon: 'bulk' },
  ];
  const name = user?.fullName?.trim() || null;
  const contact = user ? [user.phone, user.email].filter(Boolean).join(' · ') : '';
  return (
    <div className="space-y-5 lg:space-y-6">
      {user && (
        <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-ink-900 via-accent-900 to-accent-700 px-5 py-5 text-white shadow-card sm:px-7 sm:py-6">
          <span
            aria-hidden="true"
            className="absolute -top-20 -right-10 size-64 rounded-full bg-white/10 blur-3xl"
          />
          <div className="relative flex items-center gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-white/15 font-display text-xl font-extrabold ring-1 ring-white/25 sm:size-16 sm:text-2xl">
              {initials(name ?? user.phone ?? user.email ?? '?') || '?'}
            </span>
            <div className="min-w-0">
              <p className="font-display text-xl font-extrabold text-white sm:text-2xl">
                {name
                  ? format(t.account.hello, { name: name.split(/\s+/)[0]! })
                  : t.account.helloGuest}
              </p>
              <p className="truncate text-sm text-white/75">{contact || t.account.intro}</p>
            </div>
          </div>
        </section>
      )}
      <div className="grid gap-5 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
        <div className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <AccountNav links={links} />
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}

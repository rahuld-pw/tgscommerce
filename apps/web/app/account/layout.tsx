import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AccountNav } from '@/components/account/account-nav';
import { t } from '@/lib/i18n';

/** Private area: never indexed (D-137). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AccountLayout({ children }: { children: ReactNode }) {
  const G = t.growth;
  return (
    <div className="space-y-5">
      <AccountNav
        links={[
          { href: '/account', label: t.nav.account },
          { href: '/account/orders', label: t.nav.orders },
          { href: '/account/rewards', label: G.rewards.title },
          { href: '/account/children', label: G.children.title },
          { href: '/account/preorders', label: G.preorders.title },
        ]}
      />
      {children}
    </div>
  );
}

import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { type PanelGroup, PanelShell } from '@/components/panel-shell';
import { t } from '@/lib/i18n';
import { isSuperAdmin } from '@gk/auth';
import { requirePanel } from '@/server/auth';

/** Private area: never indexed (D-137). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requirePanel('admin', '/admin');
  const g = t.panel.groups;
  const groups: PanelGroup[] = [
    {
      label: g.overview,
      links: [
        { href: '/admin', label: t.admin.dashboard, icon: 'home' },
        { href: '/admin/reports', label: t.reports.title, icon: 'chart' },
        { href: '/admin/funnel', label: t.funnel.nav, icon: 'chart' },
        { href: '/admin/approvals', label: t.approvals.nav, icon: 'alert' },
        { href: '/admin/gst', label: t.gst.nav, icon: 'chart' },
      ],
    },
    {
      label: g.orders,
      links: [
        { href: '/admin/orders', label: t.fulfilment.orders, icon: 'box' },
        { href: '/admin/bulk', label: t.bulk.nav, icon: 'school' },
        { href: '/admin/couriers', label: t.fulfilment.courier.queue, icon: 'truck' },
        { href: '/admin/returns', label: t.fulfilment.returns, icon: 'return' },
        { href: '/admin/help', label: t.help.staff.nav, icon: 'bell' },
        { href: '/admin/refunds', label: t.fulfilment.refunds, icon: 'refund' },
        { href: '/admin/payment-check', label: t.paymentCheck.title, icon: 'alert' },
        { href: '/admin/tills', label: t.till.admin.nav, icon: 'wallet' },
      ],
    },
    {
      label: g.catalogue,
      links: [
        { href: '/admin/products', label: t.admin.products, icon: 'tag' },
        { href: '/admin/kits', label: t.admin.kits, icon: 'kit' },
        { href: '/admin/categories', label: t.admin.categories, icon: 'layers' },
        { href: '/admin/schools', label: t.admin.schools, icon: 'school' },
        { href: '/admin/lists', label: t.admin.lists, icon: 'list' },
        { href: '/admin/classes', label: t.admin.classes, icon: 'list' },
        { href: '/admin/brands', label: t.brands.nav, icon: 'tag' },
        { href: '/admin/search', label: t.searchWords.nav, icon: 'list' },
        { href: '/admin/reviews', label: t.reviews.nav, icon: 'spark' },
        { href: '/admin/booklists', label: t.growth.nav.booklists, icon: 'school' },
      ],
    },
    {
      label: g.pricing,
      links: [
        { href: '/admin/offers', label: t.pricing.admin.offers, icon: 'spark' },
        { href: '/admin/coupons', label: t.pricing.admin.coupons, icon: 'ticket' },
        { href: '/admin/credits', label: t.credits.title, icon: 'wallet' },
        { href: '/admin/shipping-fees', label: t.pricing.admin.shippingFees, icon: 'wallet' },
      ],
    },
    {
      label: g.marketing,
      links: [
        { href: '/admin/marketing', label: t.marketing.title, icon: 'megaphone' },
        { href: '/admin/deals', label: t.discover.admin.title, icon: 'spark' },
        { href: '/admin/campaigns', label: t.campaigns.nav, icon: 'bell' },
        { href: '/admin/season', label: t.season.admin.nav, icon: 'school' },
        { href: '/admin/content', label: t.content.title, icon: 'list' },
        { href: '/admin/refills', label: t.growth.nav.refills, icon: 'bell' },
      ],
    },
    {
      label: g.stock,
      links: [
        { href: '/admin/inventory', label: t.inventory.title, icon: 'warehouse' },
        { href: '/admin/transfers', label: t.inventory.transfers, icon: 'transfer' },
        { href: '/admin/transfers/balance', label: t.balance.nav, icon: 'layers' },
        { href: '/admin/purchase-orders', label: t.purchaseOrders.nav, icon: 'list' },
        { href: '/admin/write-offs', label: t.writeOffs.nav, icon: 'return' },
        { href: '/admin/locations', label: t.admin.locations, icon: 'pin' },
        { href: '/admin/pincodes', label: t.pincodes.nav, icon: 'pin' },
        { href: '/admin/import', label: t.admin.importExport, icon: 'upload' },
      ],
    },
    {
      label: g.system,
      links: [
        { href: '/admin/users', label: t.users.title, icon: 'user' },
        { href: '/admin/settings', label: t.growth.nav.settings, icon: 'wallet' },
        { href: '/admin/partner', label: t.growth.nav.partner, icon: 'chart' },
        { href: '/admin/notifications', label: t.notify.title, icon: 'bell' },
        { href: '/admin/audit', label: t.audit.title, icon: 'list' },
        ...(isSuperAdmin(user)
          ? [
              { href: '/admin/integrations', label: t.integrations.title, icon: 'plug' as const },
              { href: '/admin/reset', label: t.reset.nav, icon: 'alert' as const },
            ]
          : []),
      ],
    },
  ];
  return (
    <PanelShell
      title={t.nav.admin}
      subtitle={user.fullName ?? user.email ?? undefined}
      groups={groups}
      search={{ action: '/admin/products', placeholder: t.panel.searchProducts }}
    >
      {children}
    </PanelShell>
  );
}

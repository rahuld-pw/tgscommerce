import type { ReactNode } from 'react';
import { PanelShell } from '@/components/panel-shell';
import { t } from '@/lib/i18n';
import { isSuperAdmin } from '@gk/auth';
import { requirePanel } from '@/server/auth';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requirePanel('admin', '/admin');
  return (
    <PanelShell
      title={t.nav.admin}
      links={[
        { href: '/admin', label: t.admin.dashboard },
        { href: '/admin/reports', label: t.reports.title },
        { href: '/admin/orders', label: t.fulfilment.orders },
        { href: '/admin/couriers', label: t.fulfilment.courier.queue },
        { href: '/admin/returns', label: t.fulfilment.returns },
        { href: '/admin/refunds', label: t.fulfilment.refunds },
        { href: '/admin/products', label: t.admin.products },
        { href: '/admin/kits', label: t.admin.kits },
        { href: '/admin/categories', label: t.admin.categories },
        { href: '/admin/schools', label: t.admin.schools },
        { href: '/admin/offers', label: t.pricing.admin.offers },
        { href: '/admin/coupons', label: t.pricing.admin.coupons },
        { href: '/admin/shipping-fees', label: t.pricing.admin.shippingFees },
        { href: '/admin/inventory', label: t.inventory.title },
        { href: '/admin/transfers', label: t.inventory.transfers },
        { href: '/admin/locations', label: t.admin.locations },
        { href: '/admin/import', label: t.admin.importExport },
        { href: '/admin/notifications', label: t.notify.title },
        { href: '/admin/audit', label: t.audit.title },
        ...(isSuperAdmin(user)
          ? [{ href: '/admin/integrations', label: t.integrations.title }]
          : []),
      ]}
    >
      {children}
    </PanelShell>
  );
}

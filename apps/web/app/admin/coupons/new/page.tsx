import { adminSchools } from '@gk/core';
import { Card } from '@gk/ui';
import { saveCouponAction } from '@/app/admin/pricing-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { CouponForm } from '@/components/pricing/coupon-form';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function NewCouponPage() {
  const { ctx } = await pageAdmin();
  const schools = await adminSchools(ctx);
  return (
    <Card className="max-w-3xl">
      <h1 className="mb-4 text-2xl font-semibold">{t.pricing.admin.newCoupon}</h1>
      <AdminForm action={saveCouponAction} submitLabel="Create">
        <CouponForm schools={schools.map((s) => ({ value: s.id, label: s.name }))} />
      </AdminForm>
    </Card>
  );
}

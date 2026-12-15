import { adminCoupon, adminSchools, scopeText } from '@gk/core';
import { Card } from '@gk/ui';
import { saveCouponAction } from '@/app/admin/pricing-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { CouponForm } from '@/components/pricing/coupon-form';
import { orNotFound, pageAdmin } from '@/server/admin-page';

export default async function CouponPage({ params }: PageProps<'/admin/coupons/[id]'>) {
  const { id } = await params;
  const { ctx } = await pageAdmin();
  const [c, schools] = await Promise.all([orNotFound(adminCoupon(ctx, id)), adminSchools(ctx)]);
  return (
    <Card className="max-w-3xl">
      <h1 className="mb-4 font-mono text-2xl font-semibold">{c.code}</h1>
      <AdminForm action={saveCouponAction}>
        <CouponForm
          schools={schools.map((s) => ({ value: s.id, label: s.name }))}
          v={{ ...c, scopeText: scopeText(c.scopes) }}
        />
      </AdminForm>
    </Card>
  );
}

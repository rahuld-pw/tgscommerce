import { getShopSettings } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { saveShopSettingsAction } from '@/app/admin/growth-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Grid, rupees } from '@/components/admin/fields';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const S = t.growth.settings;

/** Payment options (COD, pay at store) and rewards (D-131, D-134). */
export default async function ShopSettingsPage() {
  const { ctx } = await pageAdmin();
  const s = await getShopSettings(ctx);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{S.title}</h1>
        <p className="mt-1 text-sm text-ink-500">{S.intro}</p>
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardTitle className="mb-4">{S.payments}</CardTitle>
          <AdminForm action={saveShopSettingsAction.bind(null, 'payments')}>
            <Check name="codEnabled" label={S.cod} defaultChecked={s.codEnabled} />
            <Field
              name="codMax"
              label={S.codMax}
              defaultValue={rupees(s.codMaxOrderPaise)}
              inputMode="decimal"
            />
            <Check
              name="payAtStoreEnabled"
              label={S.payAtStore}
              defaultChecked={s.payAtStoreEnabled}
            />
            <Field
              name="payAtStoreMax"
              label={S.payAtStoreMax}
              defaultValue={rupees(s.payAtStoreMaxPaise)}
              inputMode="decimal"
              hint={S.payAtStoreHint}
            />
            <Field name="upiVpa" label={S.upiVpa} defaultValue={s.upiVpa} hint={S.upiVpaHint} />
            <Field name="upiPayeeName" label={S.upiPayee} defaultValue={s.upiPayeeName} />
            <Field
              name="pickupExpiryDays"
              label={S.pickupExpiry}
              defaultValue={s.pickupExpiryDays}
              inputMode="numeric"
            />
          </AdminForm>
        </Card>
        <Card>
          <CardTitle className="mb-4">{S.loyalty}</CardTitle>
          <AdminForm action={saveShopSettingsAction.bind(null, 'loyalty')}>
            <Check
              name="loyaltyEnabled"
              label={S.loyaltyEnabled}
              defaultChecked={s.loyaltyEnabled}
            />
            <Grid>
              <Field
                name="earnPct"
                label={S.earnPct}
                defaultValue={s.loyaltyEarnBp / 100}
                inputMode="decimal"
              />
              <Field
                name="pointValue"
                label={S.pointValue}
                defaultValue={rupees(s.loyaltyPointPaise)}
                inputMode="decimal"
              />
              <Field
                name="minRedeem"
                label={S.minRedeem}
                defaultValue={s.loyaltyMinRedeem}
                inputMode="numeric"
              />
              <Field
                name="referrer"
                label={S.referrer}
                defaultValue={s.referralReferrerPoints}
                inputMode="numeric"
              />
              <Field
                name="referee"
                label={S.referee}
                defaultValue={s.referralRefereePoints}
                inputMode="numeric"
              />
            </Grid>
          </AdminForm>
        </Card>
      </div>
    </div>
  );
}

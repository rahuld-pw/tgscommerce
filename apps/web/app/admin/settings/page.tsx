import Link from 'next/link';
import {
  getCartReminderSettings,
  getShopSettings,
  linkedChannels,
  REMINDER_CHANNELS,
} from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { saveCartRemindersAction, saveShopSettingsAction } from '@/app/admin/growth-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Grid, rupees } from '@/components/admin/fields';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { db } from '@/server/db';
import { notifier } from '@/server/services';

const S = t.growth.settings;

/** Payment options (COD, pay at store) and rewards (D-131, D-134). */
export default async function ShopSettingsPage() {
  const { ctx } = await pageAdmin();
  const [s, reminders, linked] = await Promise.all([
    getShopSettings(ctx),
    getCartReminderSettings(db()),
    notifier().then(linkedChannels),
  ]);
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
            <Field
              name="preorderHoldDays"
              label={S.preorderHold}
              defaultValue={s.preorderHoldDays}
              inputMode="numeric"
              hint={S.preorderHoldHint}
            />
            <Field
              name="sizeStepMonths"
              label={S.sizeStep}
              defaultValue={s.sizeStepMonths}
              inputMode="numeric"
              hint={S.sizeStepHint}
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
            <p className="pt-2 text-sm font-semibold">{S.levels}</p>
            <Grid>
              <Field
                name="silverPoints"
                label={S.silverPoints}
                defaultValue={s.silverPoints}
                inputMode="numeric"
              />
              <Field
                name="silverBonus"
                label={S.silverBonus}
                defaultValue={s.silverBonusBp / 100}
                inputMode="decimal"
              />
              <Field
                name="goldPoints"
                label={S.goldPoints}
                defaultValue={s.goldPoints}
                inputMode="numeric"
              />
              <Field
                name="goldBonus"
                label={S.goldBonus}
                defaultValue={s.goldBonusBp / 100}
                inputMode="decimal"
              />
            </Grid>
            <Check
              name="birthdayEnabled"
              label={S.birthdayEnabled}
              defaultChecked={s.birthdayEnabled}
            />
            <Grid>
              <Field
                name="birthdayTreat"
                label={S.birthdayTreat}
                defaultValue={rupees(s.birthdayTreatPaise)}
                inputMode="decimal"
              />
              <Field
                name="birthdayMinOrder"
                label={S.birthdayMinOrder}
                defaultValue={rupees(s.birthdayMinOrderPaise)}
                inputMode="decimal"
              />
              <Field
                name="birthdayValidDays"
                label={S.birthdayValidDays}
                defaultValue={s.birthdayValidDays}
                inputMode="numeric"
              />
            </Grid>
          </AdminForm>
        </Card>
        <Card data-testid="approval-limits">
          <CardTitle className="mb-1">{t.approvals.settings.title}</CardTitle>
          <p className="mb-4 text-sm text-ink-500">{t.approvals.settings.hint}</p>
          <AdminForm action={saveShopSettingsAction.bind(null, 'approvals')}>
            <Grid>
              <Field
                name="offerPct"
                label={t.approvals.settings.offerPct}
                defaultValue={s.approvalOfferBp / 100}
                inputMode="decimal"
              />
              <Field
                name="offerFlat"
                label={t.approvals.settings.offerFlat}
                defaultValue={rupees(s.approvalOfferFlatPaise)}
                inputMode="decimal"
              />
              <Field
                name="writeOff"
                label={t.approvals.settings.writeOff}
                defaultValue={rupees(s.approvalWriteOffPaise)}
                inputMode="decimal"
              />
              <Field
                name="refund"
                label={t.approvals.settings.refund}
                defaultValue={rupees(s.approvalRefundPaise)}
                inputMode="decimal"
              />
            </Grid>
          </AdminForm>
        </Card>
        <Card data-testid="cart-reminders">
          <CardTitle className="mb-1">{S.reminders}</CardTitle>
          <p className="mb-4 text-sm text-ink-500">{S.remindersIntro}</p>
          <AdminForm action={saveCartRemindersAction}>
            <Check name="enabled" label={S.remindersOn} defaultChecked={reminders.enabled} />
            <Field
              name="delayHours"
              label={S.remindersDelay}
              defaultValue={reminders.delayHours}
              inputMode="numeric"
            />
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">{S.remindersChannels}</legend>
              {REMINDER_CHANNELS.map((c) => {
                const ok = linked.includes(c);
                return (
                  <Check
                    key={c}
                    name="channels"
                    value={c}
                    label={S.reminderChannel[c]}
                    defaultChecked={ok && reminders.channels.includes(c)}
                    disabled={!ok}
                    hint={
                      ok ? undefined : (
                        <span data-testid={`not-linked-${c}`}>
                          {S.notLinked}.{' '}
                          <Link href="/admin/integrations" className="underline">
                            {S.linkIt}
                          </Link>
                        </span>
                      )
                    }
                  />
                );
              })}
            </fieldset>
            <p className="text-xs text-ink-500">{S.remindersTemplate}</p>
          </AdminForm>
        </Card>
      </div>
    </div>
  );
}

import { adminShippingRules } from '@gk/core';
import { Card } from '@gk/ui';
import { saveShippingRuleAction } from '@/app/admin/pricing-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, rupees, Select } from '@/components/admin/fields';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

type Rule = Awaited<ReturnType<typeof adminShippingRules>>[number];

const MODES = () => [
  { value: 'pickup', label: t.catalog.pickupOnly },
  { value: 'own_delivery', label: t.catalog.ownDelivery },
  { value: 'courier', label: t.catalog.courier },
];

function RuleFields({ r, idx }: { r?: Rule; idx: string }) {
  const a = t.pricing.admin;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
      {r && <input type="hidden" name="id" value={r.id} />}
      <Select name="mode" label={a.mode} defaultValue={r?.mode ?? 'courier'} options={MODES()} />
      <Field
        id={`${idx}-wf`}
        name="weightFromG"
        label={`${a.weight} ≥`}
        type="number"
        defaultValue={r?.weightFromG ?? 0}
      />
      <Field
        id={`${idx}-wt`}
        name="weightToG"
        label={`${a.weight} <`}
        type="number"
        defaultValue={r?.weightToG}
      />
      <Field
        id={`${idx}-fee`}
        name="fee"
        label={a.fee}
        inputMode="decimal"
        defaultValue={rupees(r?.feePaise ?? 0)}
        required
      />
      <Field id={`${idx}-st`} name="stepG" label={a.step} type="number" defaultValue={r?.stepG} />
      <Field
        id={`${idx}-sf`}
        name="stepFee"
        label={a.stepFee}
        inputMode="decimal"
        defaultValue={rupees(r?.stepFeePaise)}
      />
      <Field
        id={`${idx}-fa`}
        name="freeAbove"
        label={a.freeAbove}
        inputMode="decimal"
        defaultValue={rupees(r?.freeAbovePaise)}
      />
      <Field
        id={`${idx}-pr`}
        name="priority"
        label={a.priority}
        type="number"
        defaultValue={r?.priority ?? 0}
      />
      <div className="flex items-end pb-2">
        <Check name="active" label={t.admin.active} defaultChecked={r?.active ?? true} />
      </div>
    </div>
  );
}

export default async function ShippingFeesPage() {
  const { ctx } = await pageAdmin();
  const rules = await adminShippingRules(ctx);
  const a = t.pricing.admin;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{a.shippingFees}</h1>
      <p className="max-w-3xl text-sm text-ink-700">{a.feeHint}</p>
      {rules.map((r) => (
        <Card key={r.id} data-testid="fee-rule">
          <AdminForm action={saveShippingRuleAction}>
            <RuleFields r={r} idx={r.id} />
          </AdminForm>
        </Card>
      ))}
      <Card>
        <h2 className="mb-3 text-lg font-semibold">{a.addRule}</h2>
        <AdminForm action={saveShippingRuleAction} submitLabel={a.addRule} resetOnSuccess>
          <RuleFields idx="new" />
        </AdminForm>
      </Card>
    </div>
  );
}

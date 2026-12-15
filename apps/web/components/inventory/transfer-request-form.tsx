import { requestTransferAction } from '@/app/actions/inventory';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid, Select } from '@/components/admin/fields';
import { Label } from '@gk/ui';
import { t } from '@/lib/i18n';

export function TransferRequestForm({
  partners,
  defaultFrom,
  defaultTo,
  basePath,
}: {
  partners: { id: string; code: string; name: string }[];
  defaultFrom?: string;
  defaultTo?: string;
  /** Where the new transfer's page lives, e.g. /store/<loc>/transfers. */
  basePath: string;
}) {
  const options = partners.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }));
  return (
    <AdminForm action={requestTransferAction} submitLabel={t.inventory.request}>
      <input type="hidden" name="basePath" value={basePath} />
      <Grid>
        <Select
          name="fromLocationId"
          label={t.inventory.from}
          options={options}
          defaultValue={defaultFrom}
        />
        <Select
          name="toLocationId"
          label={t.inventory.to}
          options={options}
          defaultValue={defaultTo}
        />
      </Grid>
      <div className="space-y-1">
        <Label htmlFor="f-lines">{t.inventory.transferLines}</Label>
        <textarea
          id="f-lines"
          name="lines"
          required
          rows={5}
          placeholder={'NOTEBOOK-RULED-172, 40\nPENCILS-HB, 20'}
          className="w-full rounded-md border border-ink-300 p-2 font-mono text-sm"
        />
      </div>
      <Field name="notes" label={t.inventory.notes} />
      <p className="text-xs text-ink-500">{t.inventory.requestHint}</p>
    </AdminForm>
  );
}

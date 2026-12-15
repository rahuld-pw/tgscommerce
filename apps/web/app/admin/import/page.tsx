import { Card, CardTitle } from '@gk/ui';
import { importCsv } from '@/app/admin/actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Select } from '@/components/admin/fields';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const KINDS = [
  { value: 'products', label: 'Products (one row per SKU)' },
  { value: 'kits', label: 'Kits (one row per component)' },
  { value: 'prices', label: 'Prices (by SKU code)' },
];

export default async function ImportPage() {
  await pageAdmin();
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t.admin.importExport}</h1>
      <Card>
        <CardTitle className="mb-3">{t.admin.export}</CardTitle>
        <p className="mb-3 text-sm text-ink-700">
          Export, edit in a spreadsheet, and import the same file back. Amounts are in rupees, GST
          in percent.
        </p>
        <ul className="flex flex-wrap gap-3 text-sm">
          {KINDS.map((k) => (
            <li key={k.value}>
              <a
                href={`/admin/export/${k.value}`}
                className="rounded-md border border-ink-300 px-3 py-2 hover:bg-ink-100"
                download
              >
                {k.label}
              </a>
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <CardTitle className="mb-3">{t.admin.import}</CardTitle>
        <AdminForm action={importCsv} submitLabel={t.admin.import} encType="multipart/form-data">
          <Select name="kind" label="What" options={KINDS} />
          <div className="space-y-1">
            <label htmlFor="f-csv" className="text-sm font-medium">
              CSV file (max 2 MB, 5000 rows)
            </label>
            <input
              id="f-csv"
              name="file"
              type="file"
              accept=".csv,text/csv"
              required
              className="block text-sm"
            />
          </div>
          <Check name="dryRun" label={t.admin.dryRun} defaultChecked />
          <p className="text-xs text-ink-500">
            If any row has a problem, nothing is changed. Every change is recorded in the audit log.
          </p>
        </AdminForm>
      </Card>
    </div>
  );
}

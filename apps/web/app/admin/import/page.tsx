import { csvFields, type CsvKind } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { importCsv } from '@/app/admin/actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Select } from '@/components/admin/fields';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const KINDS = [
  { value: 'products', label: 'Products (one row per SKU)' },
  { value: 'kits', label: 'Kits (one row per component)' },
  { value: 'prices', label: 'Prices (by SKU code)' },
];

const G = t.admin.csvGuide;
const TONE = {
  required: 'danger',
  conditional: 'warning',
  optional: 'neutral',
  ignored: 'neutral',
} as const;

/** Which columns each import needs, with what to put in them (D-196). */
function FieldGuide() {
  return (
    <Card data-testid="csv-guide">
      <CardTitle className="mb-2">{G.title}</CardTitle>
      <p className="mb-4 max-w-3xl text-sm text-ink-500">{G.intro}</p>
      <div className="space-y-3">
        {KINDS.map((k, i) => {
          const hints: Record<string, string> = G.hints[k.value as CsvKind];
          const fields = csvFields(k.value as CsvKind);
          return (
            <details
              key={k.value}
              open={i === 0}
              className="group rounded-xl ring-1 ring-ink-200"
              data-testid={`csv-guide-${k.value}`}
            >
              <summary className="flex cursor-pointer flex-wrap items-center gap-3 px-4 py-3 font-semibold">
                {k.label}
                <span className="text-xs font-normal text-ink-500">
                  {format(G.counts, {
                    required: fields.filter((f) => f.need === 'required').length,
                    total: fields.length,
                  })}
                </span>
                <a
                  href={`/admin/export/${k.value}?template=1`}
                  download
                  className="ml-auto text-sm font-medium text-brand-700 hover:underline"
                >
                  {G.template}
                </a>
              </summary>
              <div className="overflow-x-auto border-t border-ink-100">
                <table className="w-full text-sm">
                  <thead className="text-left">
                    <tr>
                      <th className="px-4 py-2">{G.column}</th>
                      <th className="px-4 py-2">{G.need}</th>
                      <th className="px-4 py-2">{G.what}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fields.map((f) => (
                      <tr key={f.column} className="border-t border-ink-100 align-top">
                        <td className="px-4 py-2 font-mono text-xs whitespace-nowrap">
                          {f.column}
                        </td>
                        <td className="px-4 py-2 whitespace-nowrap">
                          <Badge tone={TONE[f.need]}>{G.needs[f.need]}</Badge>
                          {f.headerRequired && f.need !== 'required' && (
                            <span className="mt-1 block text-xs text-ink-500">{G.headerOnly}</span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-ink-700">{hints[f.column] ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          );
        })}
      </div>
    </Card>
  );
}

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
      <FieldGuide />
    </div>
  );
}

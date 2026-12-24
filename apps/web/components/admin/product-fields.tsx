import { classLevels } from '@gk/validators';
import { t } from '@/lib/i18n';
import { Field, Grid, Select } from './fields';
import { SlugField } from '@/components/admin/slug-field';

type Option = { value: string; label: string };
/** Class levels for admin pickers, hidden ones marked (D-186). Await `classesReady()` first. */
export const gradeOptions = (): Option[] =>
  classLevels().map((l) => ({
    value: String(l.grade),
    label: l.active ? l.label : `${l.label} (hidden)`,
  }));
export const GST_OPTIONS: Option[] = ['0', '5', '12', '18', '28'].map((v) => ({
  value: v,
  label: `${v}%`,
}));
export const STATUS_OPTIONS: Option[] = ['draft', 'active', 'archived'].map((v) => ({
  value: v,
  label: v,
}));

/** Fields shared by products and kits. */
export function CommonProductFields({
  p,
  categories,
}: {
  p?: {
    name: string;
    slug: string;
    status: string;
    description: string;
    categoryId: string;
    hsnCode: string | null;
    gstRateBp: number;
  } | null;
  categories: Option[];
}) {
  return (
    <>
      <Field name="name" label={t.admin.name} defaultValue={p?.name} required />
      <Grid>
        <SlugField defaultValue={p?.slug} />
        <Select
          name="status"
          label={t.admin.status}
          defaultValue={p?.status ?? 'draft'}
          options={STATUS_OPTIONS}
        />
      </Grid>
      <Select
        name="categoryId"
        label={t.admin.category}
        defaultValue={p?.categoryId}
        options={categories}
      />
      <Grid>
        <Field
          name="hsnCode"
          label={t.admin.hsnCode}
          hint={t.admin.hsnOptional}
          defaultValue={p?.hsnCode ?? ''}
          inputMode="numeric"
        />
        <Select
          name="gstPercent"
          label="GST rate"
          defaultValue={p ? String(p.gstRateBp / 100) : '0'}
          options={GST_OPTIONS}
        />
      </Grid>
      <div className="space-y-1">
        <label htmlFor="f-description" className="text-sm font-medium">
          {t.catalog.description}
        </label>
        <textarea
          id="f-description"
          name="description"
          defaultValue={p?.description}
          rows={4}
          className="w-full rounded-md border border-ink-300 p-2 text-sm"
        />
      </div>
    </>
  );
}

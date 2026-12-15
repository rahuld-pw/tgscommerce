import { t } from '@/lib/i18n';
import { Check, Field, Grid, Select } from './fields';
import { CommonProductFields, GRADE_OPTIONS } from './product-fields';

export function ProductForm({
  categories,
  schools,
  p,
}: {
  categories: { value: string; label: string }[];
  schools: { value: string; label: string }[];
  p?: Parameters<typeof CommonProductFields>[0]['p'] & {
    id: string;
    brand: string | null;
    board: string | null;
    subject: string | null;
    language: string | null;
    openBoxDefault: boolean;
    grades: number[];
    schoolIds: string[];
  };
}) {
  return (
    <>
      {p && <input type="hidden" name="id" value={p.id} />}
      <CommonProductFields p={p} categories={categories} />
      <Grid>
        <Field name="brand" label={t.catalog.brand} defaultValue={p?.brand} />
        <Field name="board" label={t.catalog.board} defaultValue={p?.board} placeholder="CBSE" />
        <Field name="subject" label={t.catalog.subject} defaultValue={p?.subject} />
        <Field name="language" label={t.catalog.language} defaultValue={p?.language} />
        <Select
          name="grades"
          label={t.catalog.classes}
          multiple
          defaultValue={p?.grades.map(String)}
          options={GRADE_OPTIONS}
        />
        <Select
          name="schoolIds"
          label={t.catalog.schools}
          multiple
          defaultValue={p?.schoolIds}
          options={schools}
        />
      </Grid>
      <Check
        name="openBoxDefault"
        label="Open-box delivery by default"
        defaultChecked={p?.openBoxDefault}
      />
    </>
  );
}

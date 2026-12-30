import type { CatalogTerm } from '@gk/core';
import { ChipChecks } from './chip-checks';
import { t } from '@/lib/i18n';
import { Check, Field, Grid, Select } from './fields';
import { TermPicker } from './term-picker';
import { CommonProductFields, gradeOptions } from './product-fields';

export function ProductForm({
  categories,
  schools,
  terms,
  brands,
  p,
}: {
  categories: { value: string; label: string }[];
  /** Brands to choose from (D-177). */
  brands: { value: string; label: string }[];
  schools: { value: string; label: string }[];
  terms: CatalogTerm[];
  p?: Parameters<typeof CommonProductFields>[0]['p'] & {
    id: string;
    brandId: string | null;
    board: string | null;
    subject: string | null;
    language: string | null;
    author: string | null;
    isbn: string | null;
    edition: string | null;
    openBoxDefault: boolean;
    privateLabel: boolean;
    checkoutAddon: boolean;
    kitOnly: boolean;
    personalised: boolean;
    grades: number[];
    schoolIds: string[];
    termIds: string[];
  };
}) {
  const B = t.admin.book;
  return (
    <>
      {p && <input type="hidden" name="id" value={p.id} />}
      <CommonProductFields p={p} categories={categories} />
      <Grid>
        <Select
          name="brandId"
          label={t.catalog.brand}
          defaultValue={p?.brandId}
          options={[{ value: '', label: t.brands.none }, ...brands]}
        />
        <Field name="author" label={B.author} defaultValue={p?.author} />
        <Field name="isbn" label={B.isbn} defaultValue={p?.isbn} placeholder="978…" />
        <Field name="edition" label={B.edition} defaultValue={p?.edition} hint={B.editionHint} />
        <ChipChecks
          name="grades"
          label={t.catalog.classes}
          selected={p?.grades.map(String)}
          options={gradeOptions()}
        />
        <ChipChecks
          name="schoolIds"
          label={t.catalog.schools}
          hint={t.admin.schoolsHint}
          selected={p?.schoolIds}
          options={schools}
        />
      </Grid>
      <TermPicker terms={terms} selected={p?.termIds} />
      <Check
        name="openBoxDefault"
        label="Open-box delivery by default"
        defaultChecked={p?.openBoxDefault}
      />
      <Check name="privateLabel" label={B.privateLabel} defaultChecked={p?.privateLabel} />
      <Check name="checkoutAddon" label={B.checkoutAddon} defaultChecked={p?.checkoutAddon} />
      <Check name="kitOnly" label={B.kitOnly} defaultChecked={p?.kitOnly} />
      <p className="-mt-2 text-xs text-ink-500">{B.kitOnlyHint}</p>
      <Check name="personalised" label={B.personalised} defaultChecked={p?.personalised} />
    </>
  );
}

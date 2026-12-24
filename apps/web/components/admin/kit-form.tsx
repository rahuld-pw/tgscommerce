import type { CatalogTerm } from '@gk/core';
import { ChipChecks } from './chip-checks';
import { gradeLabel } from '@gk/validators';
import { t } from '@/lib/i18n';
import { Field, Grid, rupees, Select } from './fields';
import { CommonProductFields } from './product-fields';
import { TermPicker } from './term-picker';

type Option = { value: string; label: string };

export interface KitFormValues {
  productId: string;
  product: Parameters<typeof CommonProductFields>[0]['p'];
  skuCode: string;
  mrpPaise: number;
  pricePaise: number;
  kit: {
    stockMode: 'virtual' | 'preassembled' | 'packed';
    pricingMode: 'fixed' | 'components_minus_discount';
    kitDiscountType: 'percent' | 'flat' | null;
    kitDiscountValue: number | null;
    schoolId: string | null;
    grade: number | null;
    academicYear: string | null;
    contents: string[];
  };
  termIds: string[];
  /** All schools the kit is for; the first is its main school (`kits.school_id`). */
  schoolIds?: string[];
  components: { sku_code: string; quantity: number; optional: boolean }[];
}

export function KitForm({
  categories,
  schools,
  terms,
  v,
}: {
  categories: Option[];
  schools: Option[];
  terms: CatalogTerm[];
  v?: KitFormValues;
}) {
  const k = v?.kit;
  const S = t.admin.kitStock;
  const packed = k?.stockMode === 'packed';
  const discount =
    k?.kitDiscountType === 'percent'
      ? String((k.kitDiscountValue ?? 0) / 100)
      : k?.kitDiscountType === 'flat'
        ? rupees(k.kitDiscountValue)
        : '';
  return (
    <>
      {v && <input type="hidden" name="productId" value={v.productId} />}
      <CommonProductFields p={v?.product} categories={categories} />
      <Grid>
        <Field name="skuCode" label="Kit SKU code" defaultValue={v?.skuCode} required />
        <Field
          name="academicYear"
          label="Academic year"
          defaultValue={k?.academicYear}
          placeholder="2027-28"
        />
        <ChipChecks
          name="schoolIds"
          label={t.catalog.schools}
          hint={t.admin.kitSchoolsHint}
          selected={v?.schoolIds ?? (k?.schoolId ? [k.schoolId] : [])}
          options={schools}
        />
        <Select
          name="grade"
          label="Class"
          defaultValue={k?.grade != null ? String(k.grade) : ''}
          options={[
            { value: '', label: t.admin.none },
            ...Array.from({ length: 15 }, (_, i) => i - 2).map((g) => ({
              value: String(g),
              label: gradeLabel(g),
            })),
          ]}
        />
        <Select
          name="stockMode"
          label="Stock"
          defaultValue={k?.stockMode ?? 'virtual'}
          options={[
            { value: 'virtual', label: S.virtual },
            { value: 'preassembled', label: S.preassembled },
            { value: 'packed', label: S.packed },
          ]}
        />
        <Select
          name="pricingMode"
          label="Pricing"
          defaultValue={k?.pricingMode ?? 'fixed'}
          options={[
            { value: 'fixed', label: 'Fixed price' },
            { value: 'components_minus_discount', label: 'Components minus discount' },
          ]}
        />
        <Field
          name="fixedPrice"
          label="Fixed price (₹) — fixed pricing"
          defaultValue={k?.pricingMode === 'fixed' ? rupees(v?.pricePaise) : ''}
          inputMode="decimal"
        />
        <Field
          name="mrp"
          label="MRP override (₹, optional)"
          inputMode="decimal"
          // Packed kits have no components to add up, so their MRP is kept here.
          defaultValue={packed && v && v.mrpPaise > v.pricePaise ? rupees(v.mrpPaise) : ''}
          hint="Default: sum of component MRPs (packed kits: the price)"
        />
        <Select
          name="discountType"
          label="Discount type — components pricing"
          defaultValue={k?.kitDiscountType ?? ''}
          options={[
            { value: '', label: t.admin.none },
            { value: 'percent', label: 'Percent' },
            { value: 'flat', label: 'Flat ₹' },
          ]}
        />
        <Field
          name="discountValue"
          label="Discount (% or ₹)"
          defaultValue={discount}
          inputMode="decimal"
        />
      </Grid>
      <p className="text-xs text-ink-500">{S.packedHint}</p>
      <TermPicker terms={terms} selected={v?.termIds} />
      <div className="space-y-1">
        <label htmlFor="f-contents" className="text-sm font-medium">
          {S.contents}
        </label>
        <textarea
          id="f-contents"
          name="contents"
          rows={5}
          defaultValue={k?.contents.join('\n')}
          className="w-full rounded-md border border-ink-300 p-2 text-sm"
          placeholder={'Maths textbook (Class 5)\nEnglish reader\n6 ruled notebooks'}
        />
      </div>
      <div className="space-y-1">
        <label htmlFor="f-components" className="text-sm font-medium">
          {S.components}
        </label>
        <textarea
          id="f-components"
          name="components"
          rows={10}
          defaultValue={v?.components
            .map((c) => `${c.sku_code}, ${c.quantity}${c.optional ? ', optional' : ''}`)
            .join('\n')}
          className="w-full rounded-md border border-ink-300 p-2 font-mono text-sm"
          placeholder={'BK-MATH-1, 1\nNB-UNRULED-96, 4\nERASER-5, 1, optional'}
        />
        <p className="text-xs text-ink-500">
          One per line: SKU code, quantity, and “optional” if customers may remove it.{' '}
          {S.componentsPackedHint}
        </p>
      </div>
    </>
  );
}

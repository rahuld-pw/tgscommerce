import { gradeLabel } from '@gk/validators';
import { t } from '@/lib/i18n';
import { Field, Grid, rupees, Select } from './fields';
import { CommonProductFields } from './product-fields';

type Option = { value: string; label: string };

export interface KitFormValues {
  productId: string;
  product: Parameters<typeof CommonProductFields>[0]['p'];
  skuCode: string;
  mrpPaise: number;
  pricePaise: number;
  kit: {
    stockMode: 'virtual' | 'preassembled';
    pricingMode: 'fixed' | 'components_minus_discount';
    kitDiscountType: 'percent' | 'flat' | null;
    kitDiscountValue: number | null;
    schoolId: string | null;
    grade: number | null;
    academicYear: string | null;
  };
  components: { sku_code: string; quantity: number; optional: boolean }[];
}

export function KitForm({
  categories,
  schools,
  v,
}: {
  categories: Option[];
  schools: Option[];
  v?: KitFormValues;
}) {
  const k = v?.kit;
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
        <Select
          name="schoolId"
          label="School"
          defaultValue={k?.schoolId}
          options={[{ value: '', label: t.admin.none }, ...schools]}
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
            { value: 'virtual', label: 'Virtual (from component stock)' },
            { value: 'preassembled', label: 'Pre-assembled (own stock)' },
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
          hint="Default: sum of component MRPs"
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
      <div className="space-y-1">
        <label htmlFor="f-components" className="text-sm font-medium">
          Components
        </label>
        <textarea
          id="f-components"
          name="components"
          rows={10}
          required
          defaultValue={v?.components
            .map((c) => `${c.sku_code}, ${c.quantity}${c.optional ? ', optional' : ''}`)
            .join('\n')}
          className="w-full rounded-md border border-ink-300 p-2 font-mono text-sm"
          placeholder={'BK-MATH-1, 1\nNB-UNRULED-96, 4\nERASER-5, 1, optional'}
        />
        <p className="text-xs text-ink-500">
          One per line: SKU code, quantity, and “optional” if customers may remove it.
        </p>
      </div>
    </>
  );
}

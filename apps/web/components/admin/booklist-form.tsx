import { BOOKLIST_STATUSES, type BooklistSummary } from '@gk/core';
import { Check, Field, Grid, Select } from '@/components/admin/fields';
import { GRADE_OPTIONS } from '@/components/admin/product-fields';
import { t } from '@/lib/i18n';

const B = t.growth.booklists;

/** Fields of the booklist form (new and edit). */
export function BooklistFields({
  b,
  schools,
  notes,
}: {
  b?: BooklistSummary;
  schools: { value: string; label: string }[];
  notes?: string | null;
}) {
  const until = b?.earlyBirdUntil
    ? new Date(b.earlyBirdUntil).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    : '';
  return (
    <>
      {b && <input type="hidden" name="id" value={b.id} />}
      <Grid>
        <Select name="schoolId" label={B.school} defaultValue={b?.schoolId} options={schools} />
        <Select
          name="grade"
          label={B.grade}
          defaultValue={b ? String(b.grade) : '1'}
          options={GRADE_OPTIONS}
        />
        <Field
          name="academicYear"
          label={B.year}
          defaultValue={b?.academicYear}
          placeholder="2027-28"
          hint={B.yearHint}
          required
        />
        <Select
          name="status"
          label={B.status}
          defaultValue={b?.status ?? 'draft'}
          options={BOOKLIST_STATUSES.map((s) => ({ value: s, label: B.statuses[s] }))}
        />
      </Grid>
      <Field name="title" label={B.listTitle} defaultValue={b?.title} required />
      <Grid>
        <Field
          name="earlyBirdPct"
          label={B.earlyBirdPct}
          defaultValue={b?.earlyBirdBp ? b.earlyBirdBp / 100 : ''}
          inputMode="decimal"
          hint={B.earlyBirdHint}
        />
        <Field name="earlyBirdUntil" label={B.earlyBirdUntil} type="date" defaultValue={until} />
      </Grid>
      <div className="space-y-1.5">
        <label htmlFor="f-notes" className="text-sm font-medium">
          {B.notes}
        </label>
        <textarea
          id="f-notes"
          name="notes"
          rows={2}
          maxLength={1000}
          defaultValue={notes ?? ''}
          className="w-full rounded-xl border border-ink-300 p-2.5 text-sm"
        />
      </div>
      <Check name="preorderOpen" label={B.preorderOpen} defaultChecked={b?.preorderOpen} />
    </>
  );
}

import Link from 'next/link';
import type { Route } from 'next';
import type { BooklistSummary } from '@gk/core';
import { gradeLabel } from '@gk/validators';
import { format, t } from '@/lib/i18n';

const B = t.growth.booklists;

export function BooklistCard({ b }: { b: BooklistSummary }) {
  return (
    <Link
      href={`/booklists/${b.id}` as Route}
      className="group flex h-full flex-col rounded-2xl border border-ink-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-400 hover:shadow-md"
    >
      <span className="inline-flex size-10 items-center justify-center rounded-xl bg-brand-50 font-display text-sm font-bold text-brand-700 transition group-hover:bg-brand-600 group-hover:text-white">
        {b.grade <= 0 ? gradeLabel(b.grade).slice(0, 3) : b.grade}
      </span>
      <span className="mt-3 font-semibold group-hover:text-brand-700">{gradeLabel(b.grade)}</span>
      <span className="text-xs text-ink-500">
        {b.academicYear} · {format(B.itemsCount, { n: b.itemCount })}
      </span>
      {b.earlyBirdBp && (
        <span className="mt-2 inline-block self-start rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
          −{b.earlyBirdBp / 100}%
        </span>
      )}
    </Link>
  );
}

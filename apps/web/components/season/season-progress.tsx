import type { SeasonProgress } from '@gk/core';
import { gradeLabel } from '@gk/validators';
import { nudgeClassAction } from '@/app/admin/season-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { t } from '@/lib/i18n';

const A = t.season.admin;

/** Per-class season progress (D-191). With `nudge`, each class gets a Nudge button (admins). */
export function SeasonProgressTable({
  progress,
  schoolName,
  nudge = false,
}: {
  progress: SeasonProgress;
  schoolName: string;
  nudge?: boolean;
}) {
  const { rows, totals } = progress;
  if (!rows.length) return <p className="text-sm text-ink-500">{A.noFamilies}</p>;
  const bar = (r: { families: number; ordered: number; preordered: number }) => {
    const f = Math.max(1, r.families);
    return (
      <div className="flex h-2 w-28 overflow-hidden rounded-full bg-rose-100" aria-hidden>
        <span className="bg-emerald-500" style={{ width: `${(r.ordered / f) * 100}%` }} />
        <span className="bg-amber-400" style={{ width: `${(r.preordered / f) * 100}%` }} />
      </div>
    );
  };
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid="season-progress">
        <thead>
          <tr>
            <th className="text-left">{A.grade}</th>
            <th className="text-right">{A.families}</th>
            <th className="text-right">{A.ordered}</th>
            <th className="text-right">{A.preordered}</th>
            <th className="text-right">{A.waiting}</th>
            <th />
            {nudge ? <th /> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={String(r.grade)}>
              <td>{r.grade === null ? A.noClass : gradeLabel(r.grade)}</td>
              <td className="text-right tabular-nums">{r.families}</td>
              <td className="text-right text-emerald-700 tabular-nums">{r.ordered}</td>
              <td className="text-right text-amber-700 tabular-nums">{r.preordered}</td>
              <td className="text-right font-semibold text-rose-700 tabular-nums">{r.waiting}</td>
              <td>{bar(r)}</td>
              {nudge ? (
                <td className="text-right">
                  {r.waiting > 0 && r.grade !== null ? (
                    <AdminForm
                      action={nudgeClassAction}
                      submitLabel={A.nudge}
                      variant="secondary"
                      className="inline"
                    >
                      <input type="hidden" name="schoolId" value={progress.schoolId} />
                      <input type="hidden" name="schoolName" value={schoolName} />
                      <input type="hidden" name="grade" value={r.grade} />
                    </AdminForm>
                  ) : null}
                </td>
              ) : null}
            </tr>
          ))}
          <tr className="font-semibold">
            <td>{A.total}</td>
            <td className="text-right tabular-nums">{totals.families}</td>
            <td className="text-right tabular-nums">{totals.ordered}</td>
            <td className="text-right tabular-nums">{totals.preordered}</td>
            <td className="text-right tabular-nums">{totals.waiting}</td>
            <td>{bar(totals)}</td>
            {nudge ? <td /> : null}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

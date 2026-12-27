import type { Route } from 'next';
import Link from 'next/link';
import { listApprovals } from '@gk/core';
import { Badge, Card } from '@gk/ui';
import { cancelApprovalAction, decideApprovalAction } from '@/app/admin/approval-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Field } from '@/components/admin/fields';
import { dateTime } from '@/lib/inventory-format';
import { format, t } from '@/lib/i18n';
import { formatInr } from '@/lib/catalog-format';
import { pageAdmin } from '@/server/admin-page';

const A = t.approvals;
const TONE = {
  pending: 'warning',
  approved: 'success',
  rejected: 'neutral',
  cancelled: 'neutral',
  failed: 'danger',
} as const;

/** Second-admin approvals queue (D-193). */
export default async function ApprovalsPage({ searchParams }: PageProps<'/admin/approvals'>) {
  const { ctx } = await pageAdmin();
  const tab = (await searchParams).tab === 'done' ? 'done' : 'pending';
  const rows = await listApprovals(ctx, { status: tab });
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{A.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{A.hint}</p>
      </div>
      <nav className="flex gap-2" aria-label={A.title}>
        {(['pending', 'done'] as const).map((k) => (
          <Link
            key={k}
            href={(k === 'done' ? '/admin/approvals?tab=done' : '/admin/approvals') as Route}
            aria-current={tab === k ? 'page' : undefined}
            className={`rounded-full px-3 py-1 text-sm font-medium ring-1 ${
              tab === k
                ? 'bg-brand-600 text-white ring-brand-600'
                : 'bg-white text-ink-700 ring-ink-300'
            }`}
          >
            {A[k]}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-500" data-testid="approvals-empty">
          {A.none}
        </p>
      ) : (
        <ul className="space-y-3" data-testid="approval-list">
          {rows.map((r) => {
            const mine = r.requestedBy === ctx.actor.userId;
            return (
              <li key={r.id}>
                <Card data-testid="approval-row">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="info">{A.kinds[r.kind]}</Badge>
                        <Badge tone={TONE[r.status]}>{A.statuses[r.status]}</Badge>
                        {r.amountPaise !== null ? (
                          <span className="font-semibold tabular-nums">
                            {formatInr(r.amountPaise)}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-2 font-medium">{r.summary}</p>
                      <p className="mt-1 text-xs text-ink-500">
                        {format(A.askedBy, {
                          name: r.requestedByName ?? '—',
                          when: dateTime(r.createdAt),
                        })}
                      </p>
                      {r.decidedAt ? (
                        <p className="text-xs text-ink-500">
                          {format(A.decidedBy, {
                            status: A.statuses[r.status],
                            name: r.decidedByName ?? '—',
                            when: dateTime(r.decidedAt),
                          })}
                        </p>
                      ) : null}
                      {r.note ? <p className="mt-1 text-sm text-ink-700">{r.note}</p> : null}
                    </div>
                    {r.status === 'pending' ? (
                      mine ? (
                        <div className="space-y-2 text-right">
                          <p className="text-xs text-ink-500">{A.yours}</p>
                          {r.kind === 'offer' ? (
                            <AdminForm
                              action={cancelApprovalAction}
                              submitLabel={A.withdraw}
                              variant="secondary"
                            >
                              <input type="hidden" name="id" value={r.id} />
                            </AdminForm>
                          ) : null}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-end gap-2">
                          <AdminForm action={decideApprovalAction} submitLabel={A.approve}>
                            <input type="hidden" name="id" value={r.id} />
                            <input type="hidden" name="decision" value="approve" />
                            <Field name="note" label={A.note} />
                          </AdminForm>
                          <AdminForm
                            action={decideApprovalAction}
                            submitLabel={A.reject}
                            variant="secondary"
                          >
                            <input type="hidden" name="id" value={r.id} />
                            <input type="hidden" name="decision" value="reject" />
                          </AdminForm>
                        </div>
                      )
                    ) : null}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

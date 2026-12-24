import Link from 'next/link';
import { reviewQueue } from '@gk/core';
import { Card } from '@gk/ui';
import { moderateReviewAction } from '@/app/actions/wishlist-reviews';
import { AdminForm } from '@/components/admin/admin-form';
import { Field } from '@/components/admin/fields';
import { Stars } from '@/components/reviews/stars';
import { t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { pageAdmin } from '@/server/admin-page';

const R = t.reviews;
const TABS = [
  ['pending', R.tabPending],
  ['approved', R.tabApproved],
  ['rejected', R.tabRejected],
] as const;

/** Check reviews before they are published (D-182). */
export default async function AdminReviewsPage({ searchParams }: PageProps<'/admin/reviews'>) {
  const sp = await searchParams;
  const tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? 'pending';
  const { ctx } = await pageAdmin();
  const rows = await reviewQueue(ctx, { status: tab });
  return (
    <div className="space-y-6" data-testid="admin-reviews">
      <div>
        <h1 className="text-2xl font-semibold">{R.adminTitle}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{R.adminIntro}</p>
      </div>
      <div className="flex gap-4 text-sm">
        {TABS.map(([k, label]) => (
          <Link
            key={k}
            href={`/admin/reviews?tab=${k}` as never}
            className={k === tab ? 'font-semibold text-brand-700' : 'text-ink-500'}
          >
            {label}
          </Link>
        ))}
      </div>
      {!rows.length && <p className="text-sm text-ink-500">{R.queueNone}</p>}
      <div className="space-y-3">
        {rows.map((r) => (
          <Card key={r.id} className="space-y-2" data-testid="review-row">
            <div className="flex flex-wrap items-center gap-2">
              <Stars value={r.rating} />
              {r.title && <span className="font-semibold">{r.title}</span>}
            </div>
            {r.body && <p className="text-sm whitespace-pre-line">{r.body}</p>}
            <p className="text-xs text-ink-500">
              {R.product}:{' '}
              <Link
                href={`/p/${r.productSlug}` as never}
                className="text-brand-700 hover:underline"
              >
                {r.productName}
              </Link>{' '}
              · {R.author} {r.authorName} · {dateTime(r.createdAt)}
              {r.moderatedByName && ` · ${r.moderatedByName}`}
              {r.rejectReason && ` · ${r.rejectReason}`}
            </p>
            <div className="flex flex-wrap items-end gap-3">
              {r.status !== 'approved' && (
                <AdminForm
                  action={moderateReviewAction.bind(null, r.id, 'approve')}
                  submitLabel={R.approve}
                  className="flex items-end gap-2"
                />
              )}
              {r.status !== 'rejected' && (
                <AdminForm
                  action={moderateReviewAction.bind(null, r.id, 'reject')}
                  submitLabel={R.reject}
                  variant="secondary"
                  className="flex items-end gap-2"
                >
                  <Field id={`reason-${r.id}`} name="reason" label={R.reason} />
                </AdminForm>
              )}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

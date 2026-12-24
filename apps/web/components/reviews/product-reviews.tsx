import Link from 'next/link';
import { productReviews, reviewEligibility } from '@gk/core';
import { deleteReviewAction } from '@/app/actions/wishlist-reviews';
import { InlineForm } from '@/components/account/inline-form';
import { ReviewForm } from '@/components/reviews/review-form';
import { Stars } from '@/components/reviews/stars';
import { shortDate } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { db } from '@/server/db';

const R = t.reviews;
const SORTS = ['newest', 'highest', 'lowest'] as const;

/** Ratings, the approved reviews and (for buyers) the review form, on the product page. */
export async function ProductReviews({
  productId,
  slug,
  userId,
  sort,
  page,
}: {
  productId: string;
  slug: string;
  userId: string | null;
  sort?: string;
  page?: number;
}) {
  const order = SORTS.find((s) => s === sort) ?? 'newest';
  const [list, me] = await Promise.all([
    productReviews(db(), productId, { sort: order, page: page ?? 1, pageSize: 10 }),
    reviewEligibility(db(), userId, productId),
  ]);
  const { summary } = list;
  const sortLabel = { newest: R.sortNewest, highest: R.sortHighest, lowest: R.sortLowest };
  const more = list.page * list.pageSize < list.total;
  return (
    <section
      id="reviews"
      className="scroll-mt-32 rounded-3xl bg-white p-5 ring-1 ring-ink-300/50 sm:p-6"
      data-testid="product-reviews"
    >
      <h2 className="mb-4 text-lg font-bold">{R.title}</h2>
      <div className="grid gap-6 md:grid-cols-[16rem_1fr]">
        <div className="space-y-3">
          {summary.count ? (
            <>
              <p className="flex items-center gap-2">
                <span className="text-4xl font-extrabold" data-testid="rating-average">
                  {summary.average?.toFixed(1)}
                </span>
                <span>
                  <Stars value={summary.average ?? 0} size="size-5" />
                  <span className="block text-xs text-ink-500">
                    {summary.count === 1 ? R.count1 : format(R.count, { n: summary.count })}
                  </span>
                </span>
              </p>
              <ul className="space-y-1">
                {[5, 4, 3, 2, 1].map((n) => {
                  const c = summary.histogram[n - 1] ?? 0;
                  const pct = summary.count ? Math.round((c / summary.count) * 100) : 0;
                  return (
                    <li key={n} className="flex items-center gap-2 text-xs">
                      <span className="w-12">{n === 1 ? R.star1 : format(R.stars, { n })}</span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-ink-100">
                        <span className="block h-full bg-amber-400" style={{ width: `${pct}%` }} />
                      </span>
                      <span className="w-6 text-right text-ink-500">{c}</span>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p className="text-sm text-ink-500">{R.none}</p>
          )}
          <div className="border-t border-ink-100 pt-3">
            {me.mine ? (
              <div className="space-y-2 text-sm" data-testid="my-review">
                <p className="font-medium">{R.yours}</p>
                <p className="text-ink-600">
                  {me.mine.status === 'rejected'
                    ? format(R.yourStatus.rejected, { reason: me.mine.rejectReason ?? '' })
                    : R.yourStatus[me.mine.status]}
                </p>
                <details>
                  <summary className="cursor-pointer text-brand-700">{R.edit}</summary>
                  <div className="mt-3">
                    <ReviewForm productId={productId} slug={slug} initial={me.mine} />
                  </div>
                </details>
                <InlineForm
                  action={deleteReviewAction.bind(null, me.mine.id, slug)}
                  submitLabel={R.delete}
                  variant="secondary"
                />
              </div>
            ) : me.canReview ? (
              <details open={!summary.count}>
                <summary className="cursor-pointer text-sm font-semibold text-brand-700">
                  {R.write}
                </summary>
                <div className="mt-3">
                  <ReviewForm productId={productId} slug={slug} initial={null} />
                </div>
              </details>
            ) : (
              <p className="text-xs text-ink-500">
                {me.reason === 'sign_in' ? R.signIn : R.notReceived}
              </p>
            )}
          </div>
        </div>
        <div className="space-y-4">
          {summary.count > 1 && (
            <nav className="flex gap-3 text-sm" aria-label={R.title}>
              {SORTS.map((s) => (
                <Link
                  key={s}
                  href={`/p/${slug}?rsort=${s}#reviews` as never}
                  scroll={false}
                  className={s === order ? 'font-semibold text-brand-700' : 'text-ink-500'}
                >
                  {sortLabel[s]}
                </Link>
              ))}
            </nav>
          )}
          <ul className="divide-y divide-ink-100">
            {list.items.map((r) => (
              <li key={r.id} className="py-3" data-testid="review">
                <div className="flex items-center gap-2">
                  <Stars value={r.rating} />
                  {r.title && <span className="font-semibold">{r.title}</span>}
                </div>
                {r.body && (
                  <p className="mt-1 text-sm whitespace-pre-line text-ink-700">{r.body}</p>
                )}
                <p className="mt-1 text-xs text-ink-500">
                  {r.authorName} · {shortDate(r.createdAt.slice(0, 10))} ·{' '}
                  <span className="text-success">{R.verified}</span>
                </p>
              </li>
            ))}
          </ul>
          {more && (
            <Link
              href={`/p/${slug}?rsort=${order}&rpage=${list.page + 1}#reviews` as never}
              scroll={false}
              className="text-sm font-medium text-brand-700 hover:underline"
            >
              {R.more}
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}

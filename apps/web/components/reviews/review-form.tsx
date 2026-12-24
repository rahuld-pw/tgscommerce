'use client';

import { useActionState, useState } from 'react';
import { Button } from '@gk/ui';
import { submitReviewAction } from '@/app/actions/wishlist-reviews';
import { StarIcon } from '@/components/icons';
import { format, t } from '@/lib/i18n';

const R = t.reviews;

/** Star picker + headline + text; edits go back to moderation (D-182). */
export function ReviewForm({
  productId,
  slug,
  initial,
}: {
  productId: string;
  slug: string;
  initial: { rating: number; title: string; body: string } | null;
}) {
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [state, action, pending] = useActionState(
    submitReviewAction.bind(null, productId, slug),
    null,
  );
  return (
    <form action={action} className="space-y-3" data-testid="review-form">
      <fieldset>
        <legend className="mb-1 text-sm font-medium">{R.rating}</legend>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="cursor-pointer">
              <input
                type="radio"
                name="rating"
                value={n}
                checked={rating === n}
                onChange={() => setRating(n)}
                className="sr-only"
                required
              />
              <StarIcon
                className={`size-8 ${rating >= n ? 'fill-amber-400 text-amber-400' : 'text-ink-300'}`}
              />
              <span className="sr-only">{n === 1 ? R.star1 : format(R.stars, { n })}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">{R.titleField}</span>
        <input
          name="title"
          maxLength={120}
          defaultValue={initial?.title}
          className="h-10 w-full rounded-xl border border-ink-300 px-3"
        />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">{R.body}</span>
        <textarea
          name="body"
          maxLength={2000}
          rows={4}
          defaultValue={initial?.body}
          className="w-full rounded-xl border border-ink-300 px-3 py-2"
        />
        <span className="mt-1 block text-xs text-ink-500">{R.bodyHint}</span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || !rating}>
          {R.submit}
        </Button>
        {state && (
          <p role="status" className={`text-sm ${state.ok ? 'text-success' : 'text-danger'}`}>
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}

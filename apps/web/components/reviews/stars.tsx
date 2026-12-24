import { StarIcon } from '@/components/icons';
import { format, t } from '@/lib/i18n';

/** Five stars filled to the rating (rounded to a half), with an accessible label. */
export function Stars({ value, size = 'size-4' }: { value: number; size?: string }) {
  const r = Math.round(value * 2) / 2;
  return (
    <span
      className="inline-flex items-center"
      role="img"
      aria-label={format(t.reviews.outOf, { avg: value.toFixed(1) })}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <StarIcon
          key={n}
          className={`${size} ${
            r >= n
              ? 'fill-amber-400 text-amber-400'
              : r >= n - 0.5
                ? 'fill-amber-200 text-amber-400'
                : 'text-ink-300'
          }`}
        />
      ))}
    </span>
  );
}

/** "★★★★☆ 4.2 (18 reviews)" next to a product title. */
export function RatingLine({ rating }: { rating: { average: number; count: number } | null }) {
  if (!rating?.count) return null;
  return (
    <a
      href="#reviews"
      className="inline-flex items-center gap-2 text-sm text-ink-700 hover:underline"
    >
      <Stars value={rating.average} />
      <span className="font-semibold">{rating.average.toFixed(1)}</span>
      <span className="text-ink-500">
        ({rating.count === 1 ? t.reviews.count1 : format(t.reviews.count, { n: rating.count })})
      </span>
    </a>
  );
}

'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { toggleWishlistAction } from '@/app/actions/wishlist-reviews';
import { HeartIcon } from '@/components/icons';
import { t } from '@/lib/i18n';

const W = t.wishlist;

/** Save the product to a wishlist, for the family or one child (D-181). */
export function WishlistButton({
  productId,
  slug,
  signedIn,
  savedFor,
  childOptions,
}: {
  productId: string;
  slug: string;
  signedIn: boolean;
  /** Lists it is already on: null = the family list, else child ids. */
  savedFor: (string | null)[];
  childOptions: { id: string; name: string }[];
}) {
  const [childId, setChildId] = useState<string>('');
  const [state, action, pending] = useActionState(
    toggleWishlistAction.bind(null, productId, slug),
    null,
  );
  if (!signedIn)
    return (
      <Link
        href={`/login?next=/p/${slug}` as never}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-700 hover:text-brand-700"
      >
        <HeartIcon className="size-5" />
        {W.signIn}
      </Link>
    );
  const saved = savedFor.includes(childId || null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2" data-testid="wishlist-form">
      {childOptions.length > 0 && (
        <select
          name="childId"
          value={childId}
          onChange={(e) => setChildId(e.target.value)}
          aria-label={W.forWhom}
          className="h-9 rounded-full border border-ink-300 bg-white px-3 text-sm"
        >
          <option value="">{W.forMe}</option>
          {childOptions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}
      <input type="hidden" name="op" value={saved ? 'remove' : 'add'} />
      <button
        type="submit"
        disabled={pending}
        aria-pressed={saved}
        className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium ring-1 transition ${
          saved
            ? 'bg-rose-50 text-rose-700 ring-rose-200'
            : 'bg-white text-ink-700 ring-ink-300 hover:text-rose-700'
        }`}
      >
        <HeartIcon className={`size-5 ${saved ? 'fill-rose-500 text-rose-500' : ''}`} />
        {saved ? W.saved : W.save}
      </button>
      {state && (
        <span role="status" className={`text-xs ${state.ok ? 'text-success' : 'text-danger'}`}>
          {state.message}
        </span>
      )}
    </form>
  );
}

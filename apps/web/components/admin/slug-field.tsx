'use client';

import { useEffect, useRef } from 'react';
import { Input, Label } from '@gk/ui';
import { slugify } from '@gk/validators';
import { t } from '@/lib/i18n';

/**
 * Slug input that follows the form's `name` field until the admin edits it by hand.
 * It stays optional: an empty slug is filled from the name on the server too.
 */
export function SlugField({
  defaultValue,
  hint,
  source = 'name',
}: {
  defaultValue?: string | null;
  hint?: string;
  /** Name of the input to follow. */
  source?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const slug = ref.current;
    const from = slug?.form?.elements.namedItem(source);
    if (!slug || !(from instanceof HTMLInputElement)) return;
    // Follow the name while the slug is empty or still matches what the name gives.
    let auto = !slug.value || slug.value === slugify(from.value);
    const onName = () => {
      if (auto) slug.value = slugify(from.value);
    };
    const onSlug = () => {
      auto = slug.value === '';
    };
    from.addEventListener('input', onName);
    slug.addEventListener('input', onSlug);
    return () => {
      from.removeEventListener('input', onName);
      slug.removeEventListener('input', onSlug);
    };
  }, [source]);
  return (
    <div className="space-y-1.5">
      <Label htmlFor="f-slug">{t.admin.slug}</Label>
      <Input
        ref={ref}
        id="f-slug"
        name="slug"
        defaultValue={defaultValue ?? ''}
        placeholder={t.admin.slugAuto}
        pattern="[a-z0-9]+(-[a-z0-9]+)*"
      />
      <p className="text-xs leading-snug text-ink-500">{hint ?? t.admin.categoryList.slugHint}</p>
    </div>
  );
}

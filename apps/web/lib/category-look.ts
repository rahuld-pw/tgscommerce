/** Picture and colour per top-level category slug; anything else gets the default. */
const CATEGORY_LOOK: Record<string, { emoji: string; tint: string }> = {
  books: { emoji: '📚', tint: 'from-accent-50 to-accent-100 text-accent-700' },
  stationery: { emoji: '✏️', tint: 'from-brand-50 to-brand-100 text-brand-700' },
  uniforms: { emoji: '👕', tint: 'from-sky-50 to-sky-100 text-sky-800' },
  kits: { emoji: '🎒', tint: 'from-amber-50 to-amber-100 text-amber-800' },
  accessories: { emoji: '🧢', tint: 'from-emerald-50 to-emerald-100 text-emerald-800' },
};
const DEFAULT_LOOK = { emoji: '🛍️', tint: 'from-ink-100 to-white text-ink-700' };

export const categoryLook = (slug: string) => CATEGORY_LOOK[slug] ?? DEFAULT_LOOK;

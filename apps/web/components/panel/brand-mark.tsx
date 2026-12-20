/** The "G" mark (same look as the storefront header), safe to use in client components. */
export function BrandMarkClient({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-400 via-brand-500 to-brand-700 font-display text-lg font-extrabold text-white shadow-sm ${className}`}
    >
      G
    </span>
  );
}

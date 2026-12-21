/**
 * The shop's mark: the logo uploaded at Admin → Site content, or the default emblem (an open
 * book under a rising sun). Plain markup, so server and client components can both use it.
 */
export function BrandMark({
  logoUrl,
  className = '',
}: {
  logoUrl?: string | null;
  className?: string;
}) {
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt=""
        data-testid="brand-logo"
        className={`h-9 w-auto max-w-[9rem] shrink-0 object-contain ${className}`}
      />
    );
  }
  return <DefaultMark className={`size-9 shrink-0 ${className}`} />;
}

export function DefaultMark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" className={className} data-testid="brand-mark">
      <rect width="40" height="40" rx="11" fill="#1e1b4b" />
      <circle cx="20" cy="17" r="5.5" fill="#fb923c" />
      <g stroke="#fdba74" strokeWidth="1.6" strokeLinecap="round">
        <path d="M20 7.2v2.3M11.6 10.6l1.6 1.6M28.4 10.6l-1.6 1.6M8.6 18h2.3M31.4 18h-2.3" />
      </g>
      <path d="M7.5 22.5c4.6-1.9 8.8-1.6 12.5 1.3v8.7c-3.7-2.6-7.9-3-12.5-1.2z" fill="#fff" />
      <path d="M32.5 22.5c-4.6-1.9-8.8-1.6-12.5 1.3v8.7c3.7-2.6 7.9-3 12.5-1.2z" fill="#e0e7ff" />
    </svg>
  );
}

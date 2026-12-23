import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode, SVGProps } from 'react';

/** Title row for an account page (D-149). */
export function PageHead({ title, intro }: { title: string; intro?: string }) {
  return (
    <div>
      <h1 className="font-display text-2xl font-extrabold text-ink-900">{title}</h1>
      {intro && <p className="mt-1 text-sm text-ink-500">{intro}</p>}
    </div>
  );
}

/** Friendly empty state with an icon and an optional next step. */
export function EmptyState({
  icon: Icon,
  text,
  cta,
}: {
  icon: (p: SVGProps<SVGSVGElement>) => ReactNode;
  text: string;
  cta?: { href: string; label: string };
}) {
  return (
    <div className="rounded-3xl border border-dashed border-ink-300 bg-white px-6 py-10 text-center">
      <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-brand-50 text-brand-600">
        <Icon className="size-7" />
      </span>
      <p className="mx-auto mt-3 max-w-sm text-sm text-ink-700">{text}</p>
      {cta && (
        <Link
          href={cta.href as Route}
          className="mt-4 inline-flex h-10 items-center rounded-full bg-brand-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700"
        >
          {cta.label}
        </Link>
      )}
    </div>
  );
}

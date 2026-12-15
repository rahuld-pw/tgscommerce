import Link from 'next/link';
import type { ReactNode } from 'react';

export function PanelShell({
  title,
  links,
  children,
}: {
  title: string;
  links: { href: string; label: string }[];
  children: ReactNode;
}) {
  return (
    <div className="grid gap-6 md:grid-cols-[14rem_1fr]">
      <aside
        aria-label={`${title} navigation`}
        className="rounded-lg border border-ink-300 bg-white p-4"
      >
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-500">{title}</p>
        <ul className="space-y-1 text-sm">
          {links.map((l) => (
            <li key={l.href}>
              <Link href={l.href as never} className="block rounded px-2 py-1 hover:bg-ink-100">
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

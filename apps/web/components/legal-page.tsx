import type { LegalSection } from '@gk/i18n';
import { format, t } from '@/lib/i18n';

/** Renders a built-in draft policy from `t.legal` with the business details filled in. */
export function LegalPage({
  title,
  intro,
  sections,
  values,
  updated,
}: {
  title: string;
  intro: string;
  sections: readonly LegalSection[];
  values: Record<string, string | number>;
  updated: string;
}) {
  return (
    <article className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-sm text-ink-500">{format(t.legal.updated, { date: updated })}</p>
        <p role="note" className="rounded-md bg-brand-50 p-3 text-sm text-brand-700">
          {t.legal.draftNotice}
        </p>
        <p>{format(intro, values)}</p>
      </header>
      {sections.map((s) => (
        <section key={s.title} className="space-y-2">
          <h2 className="text-lg font-semibold">{s.title}</h2>
          {s.body.map((p) => (
            <p key={p} className="leading-relaxed text-ink-700">
              {format(p, values)}
            </p>
          ))}
        </section>
      ))}
    </article>
  );
}

/** Long date for an IST calendar date (YYYY-MM-DD). */
export function policyDate(date: string): string {
  return new Date(`${date}T00:00:00+05:30`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

/**
 * A policy written by an admin: blank lines separate paragraphs, a line starting with "## "
 * is a heading, lines starting with "- " are list items. Plain text only, never HTML.
 */
export function CustomPolicy({
  title,
  body,
  updated,
}: {
  title: string;
  body: string;
  updated: string;
}) {
  const blocks = body
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  return (
    <article className="mx-auto max-w-3xl space-y-5" data-testid="custom-policy">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold">{title}</h1>
        {updated && (
          <p className="text-sm text-ink-500">
            {format(t.legal.updated, { date: policyDate(updated) })}
          </p>
        )}
      </header>
      {blocks.map((b, i) => {
        if (b.startsWith('## '))
          return (
            <h2 key={i} className="pt-2 text-lg font-semibold">
              {b.slice(3).split('\n')[0]}
            </h2>
          );
        const lines = b.split('\n');
        if (lines.every((l) => l.startsWith('- ')))
          return (
            <ul key={i} className="list-disc space-y-1 pl-5 leading-relaxed text-ink-700">
              {lines.map((l, j) => (
                <li key={j}>{l.slice(2)}</li>
              ))}
            </ul>
          );
        return (
          <p key={i} className="leading-relaxed whitespace-pre-line text-ink-700">
            {b}
          </p>
        );
      })}
    </article>
  );
}

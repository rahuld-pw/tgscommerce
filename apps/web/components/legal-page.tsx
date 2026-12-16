import type { LegalSection } from '@gk/i18n';
import { format, t } from '@/lib/i18n';

/** Renders a policy from `t.legal` with the business details filled in. */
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

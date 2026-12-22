import type { CatalogTerm } from '@gk/core';
import { CATALOG_TERM_KINDS } from '@gk/validators';
import { t } from '@/lib/i18n';

/**
 * Board / stream / subject / medium / publisher / section tags for a product or kit (D-123):
 * one group of checkboxes per list. Posts `termIds`; `termsShown` tells the action the picker
 * was on the form, so an empty selection clears the tags.
 */
export function TermPicker({
  terms,
  selected = [],
}: {
  terms: CatalogTerm[];
  selected?: string[];
}) {
  const L = t.admin.listsPage;
  const on = new Set(selected);
  const groups = CATALOG_TERM_KINDS.map((kind) => ({
    kind,
    // Inactive entries stay visible only where already ticked, so saving keeps them.
    terms: terms.filter((x) => x.kind === kind && (x.active || on.has(x.id))),
  })).filter((g) => g.terms.length);
  return (
    <fieldset className="space-y-3" data-testid="term-picker">
      <input type="hidden" name="termsShown" value="1" />
      <legend className="text-sm font-medium">{L.tags}</legend>
      <p className="text-xs text-ink-500">{groups.length ? L.tagsHint : L.noLists}</p>
      {groups.map((g) => (
        <div key={g.kind} role="group" aria-label={t.catalog.termKinds[g.kind]}>
          <p className="mb-1.5 text-xs font-semibold tracking-wide text-ink-500 uppercase">
            {t.catalog.termKinds[g.kind]}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {g.terms.map((x) => (
              <label
                key={x.id}
                className="flex cursor-pointer items-center gap-1.5 rounded-full border border-ink-300/80 bg-white px-3 py-1 text-sm has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-800"
              >
                <input
                  type="checkbox"
                  name="termIds"
                  value={x.id}
                  defaultChecked={on.has(x.id)}
                  className="size-3.5 accent-brand-600"
                />
                {x.name}
              </label>
            ))}
          </div>
        </div>
      ))}
    </fieldset>
  );
}

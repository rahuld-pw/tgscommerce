import { movementTypes } from '@gk/validators';
import { Button } from '@gk/ui';
import { t } from '@/lib/i18n';
import { movementLabel } from '@/lib/inventory-format';

/** GET filter form for the ledger view. */
export function MovementFilters({
  type,
  locations,
  locationId,
}: {
  type?: string;
  locations?: { id: string; code: string }[];
  locationId?: string;
}) {
  return (
    <form className="flex flex-wrap items-end gap-3">
      {locations && (
        <label className="space-y-1 text-sm">
          <span className="block font-medium">{t.inventory.location}</span>
          <select
            name="location"
            defaultValue={locationId ?? ''}
            className="h-10 rounded-md border border-ink-300 bg-white px-2"
          >
            <option value="">—</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.code}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="space-y-1 text-sm">
        <span className="block font-medium">{t.inventory.type}</span>
        <select
          name="type"
          defaultValue={type ?? ''}
          className="h-10 rounded-md border border-ink-300 bg-white px-2"
        >
          <option value="">—</option>
          {movementTypes.map((m) => (
            <option key={m} value={m}>
              {movementLabel(m)}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" variant="secondary">
        {t.catalog.applyFilters}
      </Button>
    </form>
  );
}

export function readMovementType(v: unknown) {
  return typeof v === 'string' && (movementTypes as readonly string[]).includes(v)
    ? (v as (typeof movementTypes)[number])
    : undefined;
}

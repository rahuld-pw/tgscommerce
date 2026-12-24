type Option = { value: string; label: string };

/**
 * A group of checkbox chips for picking several values (schools, classes). Easier than a
 * multi-select list, which needs Ctrl/Cmd-click. Posts one `name` value per ticked chip.
 */
export function ChipChecks({
  name,
  label,
  hint,
  options,
  selected = [],
}: {
  name: string;
  label: string;
  hint?: string;
  options: Option[];
  selected?: string[];
}) {
  const on = new Set(selected);
  return (
    <fieldset className="space-y-1.5 sm:col-span-2" data-testid={`chips-${name}`}>
      <legend className="text-sm font-medium">{label}</legend>
      {hint && <p className="text-xs text-ink-500">{hint}</p>}
      <div className="flex max-h-56 flex-wrap gap-1.5 overflow-y-auto pt-1">
        {options.map((o) => (
          <label
            key={o.value}
            className="flex cursor-pointer items-center gap-1.5 rounded-full border border-ink-300/80 bg-white px-3 py-1 text-sm has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-800"
          >
            <input
              type="checkbox"
              name={name}
              value={o.value}
              defaultChecked={on.has(o.value)}
              className="size-3.5 accent-brand-600"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

import type { ReactNode } from 'react';
import { Input, Label } from '@gk/ui';

/** Labelled input for admin forms (server component; plain HTML so it works without JS). */
export function Field({
  name,
  label,
  defaultValue,
  type = 'text',
  required,
  hint,
  id: idProp,
  ...rest
}: {
  /** Needed when the same field name appears more than once on a page. */
  id?: string;
  name: string;
  label: string;
  defaultValue?: string | number | null;
  type?: string;
  required?: boolean;
  hint?: string;
  inputMode?: 'numeric' | 'decimal' | 'text';
  placeholder?: string;
  step?: string;
}) {
  const id = idProp ?? `f-${name}`;
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={name}
        type={type}
        defaultValue={defaultValue ?? ''}
        required={required}
        {...rest}
      />
      {hint && <p className="text-xs text-ink-500">{hint}</p>}
    </div>
  );
}

export function Select({
  name,
  label,
  defaultValue,
  options,
  multiple,
}: {
  name: string;
  label: string;
  defaultValue?: string | string[] | null;
  options: { value: string; label: string }[];
  multiple?: boolean;
}) {
  const id = `f-${name}`;
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        name={name}
        defaultValue={defaultValue ?? (multiple ? [] : '')}
        multiple={multiple}
        className={`w-full rounded-md border border-ink-300 bg-white px-2 text-sm ${multiple ? 'min-h-24 py-1' : 'h-10'}`}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Check({
  name,
  label,
  defaultChecked,
}: {
  name: string;
  label: string;
  defaultChecked?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="h-4 w-4" />
      {label}
    </label>
  );
}

export function Grid({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
}

export function rupees(paise: number | null | undefined): string {
  if (paise == null) return '';
  return (paise / 100).toFixed(2).replace(/\.00$/, '');
}

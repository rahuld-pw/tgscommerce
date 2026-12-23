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
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={name}
        type={type}
        defaultValue={defaultValue ?? ''}
        required={required}
        {...rest}
      />
      {hint && <p className="text-xs leading-snug text-ink-500">{hint}</p>}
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
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        name={name}
        defaultValue={defaultValue ?? (multiple ? [] : '')}
        multiple={multiple}
        className={`gk-select w-full ${multiple ? 'min-h-28' : ''}`}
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
  value,
  disabled,
  hint,
}: {
  name: string;
  label: string;
  defaultChecked?: boolean;
  value?: string;
  disabled?: boolean;
  hint?: ReactNode;
}) {
  return (
    <label className="gk-check">
      <input
        type="checkbox"
        name={name}
        value={value}
        defaultChecked={defaultChecked}
        disabled={disabled}
      />
      <span>
        {label}
        {hint ? <span className="block text-xs text-ink-500">{hint}</span> : null}
      </span>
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

import type { InputHTMLAttributes, LabelHTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        'h-10 w-full rounded-xl border border-ink-300/80 bg-white px-3.5 text-sm text-ink-900 shadow-[inset_0_1px_2px_rgb(28_25_23/0.04)] transition-[border-color,box-shadow] placeholder:text-ink-500/80 hover:border-ink-500/50 focus:border-brand-500 focus:ring-4 focus:ring-brand-100 focus:outline-none disabled:cursor-not-allowed disabled:bg-ink-100 aria-[invalid=true]:border-danger aria-[invalid=true]:ring-red-100',
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-[0.8rem] font-semibold text-ink-700', className)} {...props} />;
}

export function FieldError({ children, id }: { children?: ReactNode; id?: string }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="text-sm text-danger">
      {children}
    </p>
  );
}

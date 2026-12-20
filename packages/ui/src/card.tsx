import type { HTMLAttributes } from 'react';
import { cn } from './cn';

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-2xl border border-ink-300/70 bg-white p-6 shadow-[var(--shadow-card)]',
        className,
      )}
      {...props}
    />
  );
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn('text-lg font-semibold text-ink-900', className)} {...props} />;
}

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'info' | 'danger' | 'brand';

export function Badge({
  className,
  tone = 'neutral',
  children,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  const tones: Record<BadgeTone, string> = {
    neutral: 'bg-ink-100 text-ink-700 ring-ink-300/60',
    success: 'bg-green-50 text-success ring-green-600/20',
    warning: 'bg-amber-50 text-warning ring-amber-600/20',
    info: 'bg-blue-50 text-info ring-blue-600/20',
    danger: 'bg-red-50 text-danger ring-red-600/20',
    brand: 'bg-brand-50 text-brand-700 ring-brand-600/20',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
        tones[tone],
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current opacity-70" />
      {children}
    </span>
  );
}

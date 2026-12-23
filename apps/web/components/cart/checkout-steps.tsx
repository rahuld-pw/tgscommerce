import type { Route } from 'next';
import Link from 'next/link';
import { CheckIcon, ShieldIcon } from '@/components/icons';
import { t } from '@/lib/i18n';

const STEPS = [
  { key: 'cart', href: '/cart' },
  { key: 'details', href: '/checkout' },
  { key: 'pay', href: null },
] as const;

/** Cart → Details → Pay, shown on the cart, checkout and payment pages (D-151). */
export function CheckoutSteps({ current }: { current: 0 | 1 | 2 }) {
  return (
    <nav aria-label={t.cart.stepsLabel}>
      <ol className="flex items-center gap-2 text-sm font-semibold">
        {STEPS.map((s, i) => {
          const done = i < current;
          const here = i === current;
          const dot = (
            <span
              className={`grid size-7 place-items-center rounded-full text-xs ${
                done
                  ? 'bg-brand-600 text-white'
                  : here
                    ? 'bg-ink-900 text-white'
                    : 'bg-ink-100 text-ink-500 ring-1 ring-ink-300/70'
              }`}
            >
              {done ? <CheckIcon className="size-4" /> : i + 1}
            </span>
          );
          const label = t.cart.steps[s.key];
          return (
            <li
              key={s.key}
              className="flex items-center gap-2"
              aria-current={here ? 'step' : undefined}
            >
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className={`h-0.5 w-6 rounded-full sm:w-12 ${done || here ? 'bg-brand-500' : 'bg-ink-300'}`}
                />
              )}
              {done && s.href ? (
                <Link
                  href={s.href as Route}
                  className="flex items-center gap-2 text-ink-900 hover:text-brand-700"
                >
                  {dot}
                  {label}
                </Link>
              ) : (
                <span
                  className={`flex items-center gap-2 ${here ? 'text-ink-900' : 'text-ink-500'}`}
                >
                  {dot}
                  {label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Trust line under the pay button. */
export function SecureNote() {
  return (
    <p className="flex items-center justify-center gap-1.5 text-xs text-ink-500">
      <ShieldIcon className="size-4 text-success" />
      {t.cart.secure}
    </p>
  );
}

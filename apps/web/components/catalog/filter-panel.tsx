'use client';

import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { CloseIcon, FilterIcon } from '../icons';

const FILTERS_OPEN_EVENT = 'gk:filters-open';

/**
 * Wide screens: the filter form is a static sidebar. Phones and tablets: it opens as a
 * full-screen sheet from the "Filters" button in the results toolbar (`FiltersButton`).
 */
export function FilterPanel({
  children,
  labels,
}: {
  children: ReactNode;
  labels: { close: string; title: string };
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(FILTERS_OPEN_EVENT, show);
    return () => window.removeEventListener(FILTERS_OPEN_EVENT, show);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <>
      <div
        id="listing-filter-panel"
        data-open={open}
        className="fixed inset-0 z-[60] flex flex-col bg-white transition-[transform,visibility] duration-300 ease-out max-lg:data-[open=false]:invisible max-lg:data-[open=false]:translate-y-full lg:static lg:z-auto lg:block lg:bg-transparent"
      >
        <div className="flex items-center justify-between border-b border-ink-300/60 px-4 py-3 lg:hidden">
          <p className="font-display text-lg font-bold">{labels.title}</p>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="grid size-10 place-items-center rounded-xl text-ink-700 hover:bg-ink-100"
            aria-label={labels.close}
          >
            <CloseIcon className="size-6" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain lg:overflow-visible">
          {children}
        </div>
      </div>
    </>
  );
}

/** A select that submits its form on change (the Apply button stays as the no-JS path). */
export function AutoSubmitSelect(props: ComponentProps<'select'>) {
  return <select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}

/**
 * Opens the filter sheet on phones and tablets. It sits in the results toolbar, which sticks
 * under the header, so it never covers product cards or their cart buttons.
 */
export function FiltersButton({ label, activeCount }: { label: string; activeCount: number }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(FILTERS_OPEN_EVENT))}
      aria-controls="listing-filter-panel"
      aria-haspopup="dialog"
      className="inline-flex h-9 shrink-0 items-center gap-2 rounded-xl bg-ink-900 px-3.5 text-sm font-semibold text-white transition-transform active:scale-95 lg:hidden"
      data-testid="filters-button"
    >
      <FilterIcon className="size-4" />
      {label}
      {activeCount > 0 && (
        <span className="grid size-5 place-items-center rounded-full bg-brand-500 text-[0.7rem] font-bold">
          {activeCount}
        </span>
      )}
    </button>
  );
}

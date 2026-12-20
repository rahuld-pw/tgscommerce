'use client';

import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { CloseIcon, FilterIcon } from '../icons';

/**
 * Wide screens: the filter form is a static sidebar. Phones and tablets: it hides behind a
 * floating "Filters" button and opens as a full-screen sheet.
 */
export function FilterPanel({
  children,
  activeCount,
  labels,
}: {
  children: ReactNode;
  activeCount: number;
  labels: { open: string; close: string; title: string };
}) {
  const [open, setOpen] = useState(false);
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
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-controls="listing-filter-panel"
        className="fixed bottom-5 left-1/2 z-30 inline-flex h-12 -translate-x-1/2 items-center gap-2 rounded-full bg-ink-900 px-5 text-sm font-semibold text-white shadow-lift ring-4 ring-white/70 transition-transform active:scale-95 lg:hidden"
        data-testid="filters-button"
      >
        <FilterIcon className="size-4" />
        {labels.open}
        {activeCount > 0 && (
          <span className="grid size-5 place-items-center rounded-full bg-brand-500 text-[0.7rem] font-bold">
            {activeCount}
          </span>
        )}
      </button>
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

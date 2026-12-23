'use client';

/** Print the page's `[data-print-area]` (globals.css hides everything else when printing). */
export function PrintButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      data-no-guard
      onClick={() => window.print()}
      className="rounded-xl border border-ink-300 bg-white px-4 py-2 text-sm font-medium hover:border-brand-500 print:hidden"
    >
      {label}
    </button>
  );
}

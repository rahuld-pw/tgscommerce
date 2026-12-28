import type { ReactNode } from 'react';
import { format, t } from '@/lib/i18n';
import { DownloadIcon } from './icons';

/**
 * A PDF (invoice, packing slip, label, purchase order, quote): the name opens it in a new tab
 * so the page stays where it was, and the button next to it saves the file.
 */
export function PdfLink({
  href,
  name,
  children,
  className = 'font-medium text-brand-700 hover:underline',
  testId,
}: {
  href: string;
  /** Plain words for screen readers and the download button, e.g. "Invoice INV-12". */
  name: string;
  children?: ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <a
        href={href}
        target="_blank"
        rel="noopener"
        className={className}
        data-no-guard
        data-testid={testId}
        aria-label={format(t.common.openPdf, { name })}
      >
        {children ?? name}
      </a>
      <a
        href={href}
        download
        className="grid size-8 place-items-center rounded-full text-ink-500 ring-1 ring-ink-300/70 hover:text-brand-700 hover:ring-brand-400"
        data-no-guard
        data-testid={testId ? `${testId}-download` : undefined}
        aria-label={format(t.common.downloadPdf, { name })}
        title={format(t.common.downloadPdf, { name })}
      >
        <DownloadIcon className="size-4" aria-hidden="true" />
      </a>
    </span>
  );
}

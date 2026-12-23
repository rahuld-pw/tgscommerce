'use client';

import { useState } from 'react';
import { t } from '@/lib/i18n';

const B = t.growth.booklists;

/** "Share on WhatsApp" + "Copy link" for a class list (D-169). */
export function ShareButtons({
  text,
  url,
  compact,
}: {
  text: string;
  url: string;
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt(B.copyLink, url);
    }
  };
  const size = compact ? 'px-3 py-1.5 text-xs' : 'flex-1 py-2.5 text-sm';
  return (
    <div className="flex gap-2" data-testid="share-buttons" data-share-url={url}>
      <a
        href={`https://wa.me/?text=${encodeURIComponent(text)}`}
        target="_blank"
        rel="noopener noreferrer"
        data-no-guard
        className={`flex items-center justify-center gap-2 rounded-xl bg-[#25D366] font-semibold text-white shadow-sm transition hover:brightness-95 ${size}`}
      >
        {B.share}
      </a>
      <button
        type="button"
        onClick={copy}
        data-no-guard
        className={`rounded-xl border border-ink-300 font-medium hover:border-brand-500 ${size}`}
      >
        {copied ? B.copied : B.copyLink}
      </button>
    </div>
  );
}

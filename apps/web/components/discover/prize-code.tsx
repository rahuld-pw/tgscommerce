'use client';

import { useState } from 'react';
import type { PrizeView } from '@gk/core';
import { CopyIcon } from '@/components/icons';
import { t } from '@/lib/i18n';
import { prizeTerms, prizeTitle } from '@/lib/prize-format';

const P = t.discover.prizes;

/** What a prize shows once revealed: the title, the code to copy and its terms. */
export function PrizeCode({ prize }: { prize: PrizeView }) {
  const [copied, setCopied] = useState(false);
  if (prize.kind === 'none' || !prize.code)
    return <p className="text-lg font-bold text-ink-700">{P.lost}</p>;
  return (
    <div className="space-y-2 text-center" data-testid="prize-code">
      <p className="font-display text-2xl font-extrabold text-ink-900">{prizeTitle(prize)}</p>
      <p className="text-xs font-semibold tracking-wide text-ink-500 uppercase">{P.code}</p>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(prize.code!).then(() => setCopied(true));
        }}
        className="mx-auto inline-flex items-center gap-2 rounded-xl border-2 border-dashed border-brand-400 bg-brand-50 px-4 py-2 font-mono text-lg font-bold tracking-wider text-brand-800 hover:bg-brand-100"
      >
        {prize.code}
        <CopyIcon className="size-4" />
        <span className="sr-only">{copied ? P.copied : P.copy}</span>
      </button>
      {copied && <p className="text-xs font-semibold text-success">{P.copied}</p>}
      {prizeTerms(prize) && <p className="text-xs text-ink-500">{prizeTerms(prize)}</p>}
    </div>
  );
}

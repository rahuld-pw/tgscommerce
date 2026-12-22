'use client';

import { useState } from 'react';
import { t } from '@/lib/i18n';

/** Read-only invite link with a copy button. */
export function CopyLink({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex gap-2">
      <input
        readOnly
        value={value}
        aria-label={t.growth.rewards.yourLink}
        className="h-10 min-w-0 flex-1 rounded-xl border border-ink-300 bg-ink-100/40 px-3 font-mono text-sm"
        onFocus={(e) => e.currentTarget.select()}
        data-testid="invite-link"
      />
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 2000);
          });
        }}
        className="h-10 rounded-xl bg-ink-900 px-4 text-sm font-medium text-white hover:bg-ink-700"
      >
        {done ? t.growth.rewards.copied : t.growth.rewards.copy}
      </button>
    </div>
  );
}

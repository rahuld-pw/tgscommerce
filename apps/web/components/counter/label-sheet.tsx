'use client';

import { useState } from 'react';
import { Input } from '@gk/ui';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';

const C = t.counter;

export interface LabelItem {
  skuId: string;
  name: string;
  title: string;
  pricePaise: number;
  code: string;
  /** Server-built barcode SVG (bars only; no user text inside). */
  svg: string;
}

/** Choose how many labels per item; the print area repeats each label that many times. */
export function LabelSheet({ items }: { items: LabelItem[] }) {
  const [copies, setCopies] = useState<Record<string, number>>(
    Object.fromEntries(items.map((i) => [i.skuId, 1])),
  );
  return (
    <div className="space-y-4">
      <ul className="grid gap-2 print:hidden sm:grid-cols-2">
        {items.map((i) => (
          <li key={i.skuId} className="flex items-center justify-between gap-2 text-sm">
            <span>
              {i.name} · {i.title}
            </span>
            <label className="flex items-center gap-2">
              <span className="text-ink-500">{C.copies}</span>
              <Input
                type="number"
                min={0}
                max={200}
                className="w-20"
                value={copies[i.skuId] ?? 0}
                onChange={(e) =>
                  setCopies((c) => ({
                    ...c,
                    [i.skuId]: Math.max(0, Math.min(200, Number(e.target.value) || 0)),
                  }))
                }
              />
            </label>
          </li>
        ))}
      </ul>
      <div
        data-print-area
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 print:grid-cols-3"
        data-testid="label-sheet"
      >
        {items.flatMap((i) =>
          Array.from({ length: copies[i.skuId] ?? 0 }, (_, n) => (
            <div
              key={`${i.skuId}-${n}`}
              className="break-inside-avoid rounded border border-ink-300 bg-white p-2 text-center text-[11px] leading-tight"
            >
              <p className="truncate font-semibold">{i.name}</p>
              <p className="truncate">{i.title}</p>
              <span
                className="mx-auto my-1 block h-12 [&>svg]:h-12 [&>svg]:w-full"
                dangerouslySetInnerHTML={{ __html: i.svg }}
              />
              <p className="font-mono">{i.code}</p>
              <p className="text-sm font-bold">{formatInr(i.pricePaise)}</p>
            </div>
          )),
        )}
      </div>
    </div>
  );
}

'use client';

import { useEffect, useRef, useState } from 'react';
import type { PrizeView } from '@gk/core';
import { revealScratchAction } from '@/app/actions/discover';
import { GiftIcon } from '@/components/icons';
import { confetti } from '@/lib/fx';
import { t } from '@/lib/i18n';
import { PrizeCode } from './prize-code';

const P = t.discover.prizes;

/**
 * Scratch card after a first order (D-187). The prize is decided on the server when scratching
 * starts; the foil only hides it. A button reveals it at once for keyboard and screen readers.
 */
export function ScratchCard({ orderNo, initial }: { orderNo: string; initial: PrizeView | null }) {
  const [prize, setPrize] = useState<PrizeView | null>(initial);
  const [cleared, setCleared] = useState(!!initial);
  const [error, setError] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const asked = useRef(false);
  const drawing = useRef(false);

  const ask = () => {
    if (asked.current) return;
    asked.current = true;
    void revealScratchAction(orderNo).then((r) => {
      if (r.ok) setPrize(r.prize);
      else {
        setError(r.message);
        setCleared(true);
      }
    });
  };

  const finish = () => {
    setCleared(true);
    confetti(box.current);
  };

  // Paint the foil.
  useEffect(() => {
    const c = canvas.current;
    if (!c || cleared) return;
    const r = c.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    c.width = r.width * dpr;
    c.height = r.height * dpr;
    const g = c.getContext('2d');
    if (!g) return;
    g.scale(dpr, dpr);
    const grad = g.createLinearGradient(0, 0, r.width, r.height);
    grad.addColorStop(0, '#f59e0b');
    grad.addColorStop(0.5, '#fbbf24');
    grad.addColorStop(1, '#ea580c');
    g.fillStyle = grad;
    g.fillRect(0, 0, r.width, r.height);
    g.fillStyle = 'rgba(255,255,255,0.18)';
    for (let i = 0; i < 40; i++)
      g.fillRect(Math.random() * r.width, Math.random() * r.height, 3, 3);
    g.fillStyle = 'white';
    g.font = '700 20px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(`✨ ${P.scratchHint} ✨`, r.width / 2, r.height / 2 + 7);
  }, [cleared]);

  const scratch = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const c = canvas.current!;
    const g = c.getContext('2d')!;
    const r = c.getBoundingClientRect();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.arc(e.clientX - r.left, e.clientY - r.top, 22, 0, Math.PI * 2);
    g.fill();
  };
  const measure = () => {
    const c = canvas.current;
    if (!c) return;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let clear = 0;
    for (let i = 3; i < d.length; i += 64) if (d[i] === 0) clear++;
    if (clear / (d.length / 64) > 0.45) finish();
  };

  return (
    <section
      ref={box}
      className="overflow-hidden rounded-3xl bg-gradient-to-br from-amber-50 via-white to-rose-50 p-5 ring-1 ring-amber-200 sm:p-6"
      data-testid="scratch-card"
    >
      <div className="mb-4 flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-2xl bg-amber-100 text-amber-700">
          <GiftIcon className="size-6" />
        </span>
        <div>
          <h2 className="text-lg font-bold text-ink-900">{P.scratchTitle}</h2>
          <p className="text-sm text-ink-500">{P.scratchIntro}</p>
        </div>
      </div>
      <div className="relative mx-auto grid h-44 max-w-sm place-items-center overflow-hidden rounded-2xl bg-white ring-1 ring-ink-300/50">
        {error ? (
          <p className="px-4 text-center text-sm text-ink-700">{error}</p>
        ) : prize ? (
          <PrizeCode prize={prize} />
        ) : (
          <span className="text-sm text-ink-500">…</span>
        )}
        {!cleared && (
          <canvas
            ref={canvas}
            aria-hidden
            className={`absolute inset-0 size-full touch-none ${prize ? 'cursor-grab' : 'cursor-pointer'}`}
            onPointerDown={(e) => {
              drawing.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              ask();
              scratch(e);
            }}
            onPointerMove={scratch}
            onPointerUp={() => {
              drawing.current = false;
              measure();
            }}
          />
        )}
      </div>
      {!cleared && (
        <button
          type="button"
          onClick={() => {
            ask();
            finish();
          }}
          className="mx-auto mt-3 block text-sm font-semibold text-brand-700 hover:underline"
        >
          {P.scratchButton}
        </button>
      )}
    </section>
  );
}

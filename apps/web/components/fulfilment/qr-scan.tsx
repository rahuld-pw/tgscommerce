'use client';

import { useEffect, useRef, useState } from 'react';

type Messages = {
  scan: string;
  stop: string;
  denied: string;
  scanned: string;
  unsupported: string;
};

// The browser's own detector (Chrome on Android); typed here because lib.dom lacks it.
type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (o: { formats: string[] }) => Detector;

/**
 * "Scan QR" for a code field: opens the back camera and, on the first QR read, puts the scanned
 * text into the input with id `target` (D-126). The server parses it, so a QR for another order
 * is refused there. Uses BarcodeDetector where the browser has it, else jsQR on video frames.
 */
export function QrScanButton({ target, messages }: { target: string; messages: Messages }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const found = (text: string) => {
      const input = document.getElementById(target) as HTMLInputElement | null;
      if (input) {
        // Set through the native setter so React-controlled inputs see the change too.
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        set?.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      setNote(messages.scanned);
      setOpen(false);
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setNote(messages.unsupported);
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
      } catch {
        setNote(messages.denied);
        return setOpen(false);
      }
      const v = video.current;
      if (!v || stopped) return;
      v.srcObject = stream;
      await v.play().catch(() => undefined);
      const Native = (globalThis as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
      const native = Native ? new Native({ formats: ['qr_code'] }) : null;
      const jsQR = native ? null : (await import('jsqr')).default;
      const tick = async () => {
        if (stopped) return;
        if (v.readyState >= 2 && v.videoWidth) {
          try {
            if (native) {
              const [hit] = await native.detect(v);
              if (hit?.rawValue) return found(hit.rawValue);
            } else if (jsQR && ctx) {
              canvas.width = v.videoWidth;
              canvas.height = v.videoHeight;
              ctx.drawImage(v, 0, 0);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const hit = jsQR(img.data, img.width, img.height, {
                inversionAttempts: 'dontInvert',
              });
              if (hit?.data) return found(hit.data);
            }
          } catch {
            // A frame that can't be read; try the next one.
          }
        }
        timer = setTimeout(() => void tick(), 200);
      };
      void tick();
    })();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, target, messages]);

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => {
          setNote(null);
          setOpen(!open);
        }}
        className="inline-flex h-10 items-center gap-2 rounded-full bg-ink-900 px-4 text-sm font-medium text-white hover:bg-ink-700"
        data-testid="qr-scan"
      >
        {open ? messages.stop : messages.scan}
      </button>
      {open && (
        <video
          ref={video}
          muted
          playsInline
          className="aspect-square w-full max-w-xs rounded-xl bg-black object-cover"
        />
      )}
      {note && (
        <p className="text-sm text-ink-700" role="status">
          {note}
        </p>
      )}
    </div>
  );
}

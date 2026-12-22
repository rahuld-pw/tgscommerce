'use client';

import { useEffect, useState } from 'react';
import { t } from '@/lib/i18n';
import { ensureServiceWorker, isIos, isStandalone } from './sw-client';

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const DISMISS_KEY = 'gk_install_dismissed';

/**
 * Registers the service worker and offers "Install app" when the browser allows it (Android,
 * desktop Chrome/Edge) or shows the Add to Home Screen hint on iPhone. Dismissal is remembered.
 */
export function PwaRegister({ enabled }: { enabled: boolean }) {
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    void ensureServiceWorker();
    const dismissed = () => {
      try {
        return localStorage.getItem(DISMISS_KEY) === '1';
      } catch {
        return false;
      }
    };
    const onPrompt = (e: Event) => {
      e.preventDefault();
      if (!dismissed()) setInstallEvent(e as InstallEvent);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    const timer = setTimeout(() => {
      if (isIos() && !isStandalone() && !dismissed()) setShowIosHint(true);
    }, 4000);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      clearTimeout(timer);
    };
  }, [enabled]);

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* private mode */
    }
    setInstallEvent(null);
    setShowIosHint(false);
  };

  if (!installEvent && !showIosHint) return null;
  return (
    <div
      role="dialog"
      aria-labelledby="install-title"
      className="animate-rise fixed inset-x-3 bottom-20 z-50 md:bottom-3 mx-auto max-w-md rounded-2xl border border-ink-300/60 bg-white/95 p-4 shadow-lift backdrop-blur sm:right-4 sm:left-auto"
      data-testid="install-banner"
    >
      <div className="flex items-start gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static icon */}
        <img src="/icons/icon-192.png" alt="" className="size-11 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p id="install-title" className="font-display font-bold text-ink-900">
            {t.pwa.installTitle}
          </p>
          <p className="mt-0.5 text-sm text-ink-700">
            {installEvent ? t.pwa.installBody : t.pwa.iosInstall}
          </p>
          <div className="mt-3 flex gap-2">
            {installEvent && (
              <button
                type="button"
                className="h-9 rounded-full bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
                onClick={async () => {
                  await installEvent.prompt();
                  await installEvent.userChoice.catch(() => undefined);
                  setInstallEvent(null);
                }}
              >
                {t.pwa.install}
              </button>
            )}
            <button
              type="button"
              className="h-9 rounded-full px-3 text-sm font-medium text-ink-700 hover:bg-ink-100"
              onClick={dismiss}
            >
              {t.pwa.installLater}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

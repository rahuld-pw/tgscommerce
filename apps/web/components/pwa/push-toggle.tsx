'use client';

import { useEffect, useState, useTransition } from 'react';
import { removeWebPushAction, saveWebPushAction, testWebPushAction } from '@/app/actions/push';
import { t } from '@/lib/i18n';
import { BellIcon } from '../icons';
import {
  ensureServiceWorker,
  isIos,
  isStandalone,
  pushSupported,
  vapidKeyBytes,
} from './sw-client';

type Status = 'loading' | 'unsupported' | 'ios' | 'blocked' | 'off' | 'on';

async function readStatus(): Promise<Status> {
  if (!pushSupported()) return isIos() && !isStandalone() ? 'ios' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await ensureServiceWorker();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

/**
 * Turns order notifications on or off for this browser (Web Push, D-107). Shown on the
 * account page and after an order is placed (`compact`).
 */
export function PushToggle({
  publicKey,
  compact = false,
}: {
  publicKey: string | null;
  compact?: boolean;
}) {
  const [status, setStatus] = useState<Status>('loading');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    void readStatus().then(setStatus);
  }, []);

  const turnOn = () =>
    start(async () => {
      setMessage(null);
      try {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
          setStatus(permission === 'denied' ? 'blocked' : 'off');
          return;
        }
        const reg = await ensureServiceWorker();
        if (!reg || !publicKey) throw new Error('no service worker');
        await navigator.serviceWorker.ready;
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: vapidKeyBytes(publicKey),
          }));
        const r = await saveWebPushAction(sub.toJSON());
        setMessage({ ok: r.ok, text: r.message });
        setStatus(r.ok ? 'on' : 'off');
      } catch {
        setMessage({ ok: false, text: t.push.failed });
      }
    });

  const turnOff = () =>
    start(async () => {
      setMessage(null);
      const reg = await ensureServiceWorker();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        const r = await removeWebPushAction(sub.endpoint);
        await sub.unsubscribe().catch(() => false);
        setMessage({ ok: r.ok, text: r.message });
      }
      setStatus('off');
    });

  const test = () =>
    start(async () => {
      const r = await testWebPushAction();
      setMessage({ ok: r.ok, text: r.message });
    });

  if (!publicKey)
    return compact ? null : <p className="text-sm text-ink-500">{t.push.notConfigured}</p>;
  if (compact && (status === 'on' || status === 'loading' || status === 'unsupported')) return null;

  const note: Partial<Record<Status, string>> = {
    unsupported: t.push.unsupported,
    ios: t.push.iosHint,
    blocked: t.push.blocked,
    on: t.push.on,
    off: compact ? t.push.orderPrompt : t.push.off,
  };
  const button =
    'inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors disabled:opacity-60';

  return (
    <div
      className={
        compact
          ? 'flex flex-wrap items-center gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-4'
          : 'space-y-3'
      }
      data-testid="push-toggle"
      data-status={status}
    >
      {compact && (
        <span className="grid size-10 place-items-center rounded-xl bg-brand-600 text-white">
          <BellIcon className="size-5" />
        </span>
      )}
      <p className={`text-sm ${compact ? 'flex-1 font-medium text-ink-900' : 'text-ink-700'}`}>
        {status === 'loading' ? t.common.loading : note[status]}
      </p>
      <div className="flex flex-wrap gap-2">
        {status === 'off' && (
          <button
            type="button"
            onClick={turnOn}
            disabled={pending}
            className={`${button} bg-brand-600 text-white shadow-sm hover:bg-brand-700`}
          >
            <BellIcon className="size-4" />
            {pending ? t.push.working : t.push.turnOn}
          </button>
        )}
        {status === 'on' && (
          <>
            <button
              type="button"
              onClick={test}
              disabled={pending}
              className={`${button} bg-ink-900 text-white hover:bg-brand-700`}
            >
              {t.push.test}
            </button>
            <button
              type="button"
              onClick={turnOff}
              disabled={pending}
              className={`${button} border border-ink-300 bg-white text-ink-900 hover:border-brand-500`}
            >
              {t.push.turnOff}
            </button>
          </>
        )}
      </div>
      {message && (
        <p
          role="status"
          className={`w-full text-sm ${message.ok ? 'text-success' : 'text-danger'}`}
        >
          {message.text}
        </p>
      )}
    </div>
  );
}

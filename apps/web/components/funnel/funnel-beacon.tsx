'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';

const COOKIE = 'gk_fs';
const STAFF = /^\/(admin|store|agent|partner|staff)(\/|$)/;

/** The browser's random funnel session id (D-192), kept 30 minutes after the last page. */
function sessionId(): string {
  const m = document.cookie.match(/(?:^|; )gk_fs=([A-Za-z0-9_-]{16,64})/);
  const id =
    m?.[1] ??
    crypto.randomUUID?.().replaceAll('-', '') ??
    Math.random().toString(36).slice(2).padEnd(20, '0');
  document.cookie = `${COOKIE}=${id}; path=/; max-age=1800; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
  return id;
}

function send(step: string, id: string) {
  const body = JSON.stringify({ sessionId: id, step });
  if (!navigator.sendBeacon?.('/api/v1/funnel', new Blob([body], { type: 'application/json' })))
    void fetch('/api/v1/funnel', {
      method: 'POST',
      body,
      keepalive: true,
      headers: { 'content-type': 'application/json' },
    }).catch(() => undefined);
}

/**
 * Shopping funnel beacon: a visit per session, a product view on product and kit pages and
 * "paid" on the order page right after checkout. Cart and checkout are counted on the server.
 */
export function FunnelBeacon() {
  const path = usePathname();
  const params = useSearchParams();
  const placed = params.get('placed') === '1';
  useEffect(() => {
    if (STAFF.test(path)) return;
    const id = sessionId();
    const seen = sessionStorage.getItem('gk_fs_visit');
    if (seen !== id) {
      sessionStorage.setItem('gk_fs_visit', id);
      send('visit', id);
    }
    if (/^\/(p|kits)\/[^/]+$/.test(path)) send('product', id);
    if (placed && /^\/orders\//.test(path)) send('paid', id);
  }, [path, placed]);
  return null;
}

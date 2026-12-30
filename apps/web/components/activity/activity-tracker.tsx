'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useSyncExternalStore } from 'react';
import { t } from '@/lib/i18n';
import { BACKGROUND_HEADER } from '@/lib/background-fetch';

/**
 * One tracker for the whole site (shop, admin, store and delivery panels):
 *
 * - A thin bar at the top while server work runs in the background: server actions, page
 *   changes, and our own non-GET API calls (shown after 150 ms, so quick work does not flicker).
 * - Click guard: a submitted form, or a button whose click started server work, shows a spinner
 *   and ignores further clicks / Enter presses until that work has finished. So a second click
 *   cannot place an order, issue a refund or add a line twice.
 *
 * It works on any form or button, so pages need no changes. Opt out with `data-no-guard`.
 */

type Pending = {
  el: HTMLElement;
  form: HTMLFormElement | null;
  reqs: number;
  timer: number;
  /** The server has answered: the screen is updating, so new clicks are real clicks again. */
  answered: boolean;
};

let inflight = 0;
/** The bar shows only once work has run 150 ms, so quick work does not flicker. */
let shown = false;
let showTimer = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
function emit() {
  if (inflight > 0 && !shown && !showTimer)
    showTimer = window.setTimeout(() => {
      showTimer = 0;
      if (inflight > 0) {
        shown = true;
        notify();
      }
    }, 150);
  if (inflight === 0) {
    window.clearTimeout(showTimer);
    showTimer = 0;
    if (shown) {
      shown = false;
      notify();
    }
  }
}
const pending = new Set<Pending>();
const byEl = new WeakMap<HTMLElement, Pending>();
let lastClick: { el: HTMLElement; at: number } | null = null;
let lastSubmit: Pending | null = null;
let navTimer = 0;
let navigating = false;

const PENDING = 'gkPending';

function mark(p: Pending) {
  p.el.dataset[PENDING] = '1';
  p.el.setAttribute('aria-busy', 'true');
  if (p.form) p.form.dataset[PENDING] = '1';
  pending.add(p);
  byEl.set(p.el, p);
  if (p.form) byEl.set(p.form, p);
}

function clear(p: Pending) {
  window.clearTimeout(p.timer);
  if (!pending.has(p)) return;
  if (byEl.get(p.el) === p) byEl.delete(p.el);
  if (p.form && byEl.get(p.form) === p) byEl.delete(p.form);
  delete p.el.dataset[PENDING];
  p.el.removeAttribute('aria-busy');
  if (p.form) delete p.form.dataset[PENDING];
  pending.delete(p);
  if (lastSubmit === p) lastSubmit = null;
}

function clearAll() {
  for (const p of [...pending]) clear(p);
}

/** Begin a pending state; without any server work within `idleMs` it ends by itself. */
function begin(el: HTMLElement, form: HTMLFormElement | null, idleMs: number): Pending {
  const p: Pending = { el, form, reqs: 0, timer: 0, answered: false };
  mark(p);
  p.timer = window.setTimeout(() => {
    if (p.reqs === 0) clear(p);
  }, idleMs);
  // Never stay stuck, whatever happens to the request.
  window.setTimeout(() => clear(p), 30_000);
  return p;
}

function headerOf(init: RequestInit | undefined, input: RequestInfo | URL, name: string) {
  try {
    const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    return h.get(name);
  } catch {
    return null;
  }
}

function tracked(input: RequestInfo | URL, init?: RequestInit): boolean {
  // Background polling (live tracking, D-205) never shows the activity bar.
  if (headerOf(init, input, BACKGROUND_HEADER)) return false;
  if (headerOf(init, input, 'Next-Action')) return true;
  if (headerOf(init, input, 'RSC') && !headerOf(init, input, 'Next-Router-Prefetch')) return true;
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (method === 'GET' || method === 'HEAD') return false;
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  try {
    const u = new URL(url, window.location.href);
    return u.origin === window.location.origin && !u.pathname.startsWith('/api/monitoring');
  } catch {
    return false;
  }
}

function endNav() {
  if (!navigating) return;
  navigating = false;
  window.clearTimeout(navTimer);
  inflight = Math.max(0, inflight - 1);
  emit();
}

let installed = false;
function install() {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!tracked(input, init)) return original(input, init);
    const now = Date.now();
    // Who started this request: the form just submitted, or the button just clicked.
    let owner: Pending | null = null;
    if (lastSubmit && pending.has(lastSubmit)) owner = lastSubmit;
    else if (lastClick && now - lastClick.at < 600 && lastClick.el.isConnected) {
      owner = begin(lastClick.el, null, 60_000);
      lastClick = null;
    }
    if (owner) owner.reqs += 1;
    inflight += 1;
    emit();
    const done = () => {
      inflight = Math.max(0, inflight - 1);
      emit();
      if (owner) {
        owner.reqs -= 1;
        // Let React apply the response before the button takes clicks again.
        if (owner.reqs <= 0) window.setTimeout(() => owner && clear(owner), 60);
      }
    };
    try {
      const res = await original(input, init);
      if (owner) owner.answered = true;
      // The response streams the new screen: wait for the whole body, not just the headers.
      if (res.body) void res.clone().arrayBuffer().then(done, done);
      else done();
      return res;
    } catch (e) {
      done();
      throw e;
    }
  };

  document.addEventListener(
    'submit',
    (e) => {
      const form = e.target as HTMLFormElement;
      if (!(form instanceof HTMLFormElement) || form.hasAttribute('data-no-guard')) return;
      const prev = byEl.get(form);
      if (prev && !prev.answered) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (prev) clear(prev);
      const submitter =
        ((e as SubmitEvent).submitter as HTMLElement | null) ??
        form.querySelector<HTMLElement>('button[type="submit"], button:not([type])');
      // Mark now, before React sends the action (data attributes do not change the submitter's
      // name/value, which React and the browser still read).
      lastSubmit = begin(submitter ?? form, form, 500);
    },
    true,
  );

  document.addEventListener(
    'click',
    (e) => {
      const target = e.target as Element | null;
      const button = target?.closest?.('button, [role="button"]') as HTMLElement | null;
      if (button) {
        const isSubmit = (button as HTMLButtonElement).type === 'submit';
        // Still working on the last click (or the form is being sent): ignore this one.
        const form = (button as HTMLButtonElement).form;
        const prev = byEl.get(button) ?? (isSubmit && form ? byEl.get(form) : undefined);
        if (prev && !prev.answered) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        if (!isSubmit && !button.hasAttribute('data-no-guard'))
          lastClick = { el: button, at: Date.now() };
        return;
      }
      // A link to another page of the site: show the bar until the new page is in place.
      const a = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      const me = e as MouseEvent;
      if (
        a &&
        !a.target &&
        !a.hasAttribute('download') &&
        !me.metaKey &&
        !me.ctrlKey &&
        !me.shiftKey &&
        me.button === 0 &&
        a.origin === window.location.origin &&
        (a.pathname !== window.location.pathname || a.search !== window.location.search) &&
        !navigating
      ) {
        navigating = true;
        inflight += 1;
        emit();
        navTimer = window.setTimeout(endNav, 10_000);
      }
    },
    true,
  );

  for (const k of ['pushState', 'replaceState'] as const) {
    const orig = history[k].bind(history);
    history[k] = (...args: Parameters<History['pushState']>) => {
      orig(...args);
      window.setTimeout(endNav, 0);
    };
  }
  window.addEventListener('popstate', () => window.setTimeout(endNav, 0));
  window.addEventListener('pageshow', () => {
    endNav();
    clearAll();
  });
}

function useShown(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => shown,
    () => false,
  );
}

export function ActivityTracker() {
  install();
  const shown = useShown();
  const pathname = usePathname();
  useEffect(() => {
    endNav();
  }, [pathname]);
  return (
    <div
      aria-hidden={!shown}
      className={`gk-activity ${shown ? 'is-on' : ''}`}
      data-testid="activity-bar"
      data-busy={shown ? '1' : undefined}
    >
      {shown && (
        <span className="sr-only" role="status">
          {t.common.working}
        </span>
      )}
      <span className="gk-activity-bar" />
    </div>
  );
}

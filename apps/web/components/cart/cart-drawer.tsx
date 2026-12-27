'use client';

import { FreeDeliveryBar } from '@/components/cart/free-delivery-bar';
import Link from 'next/link';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react';
import { createPortal } from 'react-dom';
import {
  type DrawerData,
  cartDrawerAction,
  drawerQuantityAction,
  drawerRemoveAction,
} from '@/app/actions/cart-drawer';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { placeholderEmoji } from '../catalog/product-card';
import { CartIcon, CloseIcon, MinusIcon, PlusIcon, TrashIcon } from '../icons';

/** Fired by AddToCart after a successful add: opens the drawer with the fresh cart. */
export const CART_OPEN_EVENT = 'gk:cart-open';
export const openCartDrawer = () => window.dispatchEvent(new Event(CART_OPEN_EVENT));

/** The cart's line count, shared with the phone tab bar (BottomNav). */
let sharedCount = 0;
const countListeners = new Set<() => void>();
function publishCount(n: number) {
  if (n === sharedCount) return;
  sharedCount = n;
  for (const l of countListeners) l();
}
export function useCartCount(): number {
  return useSyncExternalStore(
    (l) => {
      countListeners.add(l);
      return () => countListeners.delete(l);
    },
    () => sharedCount,
    () => 0,
  );
}

const noopSubscribe = () => () => {};
/** True after hydration; the drawer is portalled to <body> so the header's backdrop blur doesn't clip it. */
const useMounted = () =>
  useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );

/**
 * The header's cart button and the cart that slides in from the right. Without JavaScript the
 * button is a plain link to /cart. Everything shown comes from the server (`viewCart`).
 */
export function CartDrawer({ initialCount }: { initialCount: number }) {
  const [open, setOpen] = useState(false);
  const mounted = useMounted();
  const [data, setData] = useState<DrawerData | null>(null);
  const [count, setCount] = useState(initialCount);
  const [pending, start] = useTransition();
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLAnchorElement>(null);
  const router = useRouter();

  // A fresh server render (router.refresh, navigation) brings the authoritative count.
  const [seenInitial, setSeenInitial] = useState(initialCount);
  if (seenInitial !== initialCount) {
    setSeenInitial(initialCount);
    setCount(initialCount);
  }

  const load = useCallback(
    (fn: () => Promise<DrawerData> = cartDrawerAction) =>
      start(async () => {
        const d = await fn();
        setData(d);
        setCount(d.count);
      }),
    [],
  );

  const show = useCallback(() => {
    setOpen(true);
    load();
  }, [load]);

  const hide = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => publishCount(count), [count]);

  useEffect(() => {
    window.addEventListener(CART_OPEN_EVENT, show);
    return () => window.removeEventListener(CART_OPEN_EVENT, show);
  }, [show]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && hide();
    document.addEventListener('keydown', onKey);
    // Lock page scroll without the page jumping sideways when its scrollbar goes away.
    const { overflow, paddingRight } = document.body.style;
    const gap = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (gap > 0) document.body.style.paddingRight = `${gap}px`;
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
    };
  }, [open, hide]);

  const change = (fn: () => Promise<DrawerData>) =>
    start(async () => {
      const d = await fn();
      setData(d);
      setCount(d.count);
      router.refresh();
    });

  const lines = data?.lines ?? [];
  return (
    <>
      <Link
        ref={triggerRef}
        href="/cart"
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          show();
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="relative inline-flex h-9 items-center gap-1.5 rounded-full bg-ink-900 px-3.5 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
        data-testid="cart-link"
        data-cart-target
      >
        <CartIcon className="size-4" />
        <span className="sr-only sm:not-sr-only">{t.nav.cart}</span>
        {count > 0 && (
          <span
            className="ml-0.5 grid min-w-5 place-items-center rounded-full bg-brand-400 px-1 text-xs font-bold text-ink-900"
            data-testid="cart-count"
          >
            {count}
          </span>
        )}
      </Link>

      {mounted &&
        createPortal(
          <div
            className={`fixed inset-0 z-50 overflow-hidden transition-[visibility] ${open ? 'visible' : 'invisible delay-300'}`}
            aria-hidden={!open}
          >
            <button
              type="button"
              tabIndex={-1}
              aria-label={t.cart.drawer.close}
              onClick={hide}
              className={`absolute inset-0 bg-ink-900/45 transition-opacity duration-300 ease-out ${open ? 'opacity-100' : 'opacity-0'}`}
            />
            <aside
              role="dialog"
              aria-modal="true"
              aria-labelledby="cart-drawer-title"
              data-testid="cart-drawer"
              data-open={open}
              className={`absolute inset-y-0 right-0 flex w-3/4 max-w-md flex-col bg-canvas shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform motion-reduce:transition-none sm:w-full ${open ? 'translate-x-0' : 'translate-x-full'}`}
            >
              <header className="flex items-center justify-between gap-3 border-b border-ink-300/60 bg-white px-4 py-4 sm:px-5">
                <div>
                  <h2 id="cart-drawer-title" className="font-display text-lg font-extrabold">
                    {t.cart.title}
                  </h2>
                  <p className="text-xs text-ink-500">
                    {count === 1
                      ? t.cart.drawer.oneItem
                      : format(t.cart.drawer.itemCount, { n: count })}
                  </p>
                </div>
                <button
                  ref={closeRef}
                  type="button"
                  onClick={hide}
                  aria-label={t.cart.drawer.close}
                  className="grid size-10 place-items-center rounded-full text-ink-700 transition-colors hover:bg-ink-100"
                >
                  <CloseIcon className="size-5" />
                </button>
              </header>

              <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-5" aria-busy={pending}>
                {!data && (
                  <ul className="space-y-3" aria-label={t.common.loading}>
                    {[0, 1, 2].map((i) => (
                      <li key={i} className="h-24 animate-pulse rounded-2xl bg-ink-100" />
                    ))}
                  </ul>
                )}
                {data && lines.length === 0 && (
                  <div className="grid h-full place-items-center text-center">
                    <div className="space-y-3">
                      <p className="text-5xl" aria-hidden="true">
                        🛒
                      </p>
                      <p className="font-semibold" data-testid="drawer-empty">
                        {t.cart.empty}
                      </p>
                      <p className="mx-auto max-w-xs text-sm text-ink-500">
                        {t.cart.drawer.emptyHint}
                      </p>
                      <Link
                        href="/schools"
                        onClick={hide}
                        className="inline-flex h-10 items-center rounded-full bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700"
                      >
                        {t.cart.continueShopping}
                      </Link>
                    </div>
                  </div>
                )}
                {lines.length > 0 && (
                  <ul className="space-y-3" data-testid="drawer-lines">
                    {lines.map((l) => (
                      <li
                        key={l.id}
                        className="flex gap-2.5 rounded-2xl border border-ink-300/60 bg-white p-2.5 shadow-card sm:gap-3 sm:p-3"
                        data-testid="drawer-line"
                      >
                        <div className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-gradient-to-br from-brand-50 to-accent-50 text-2xl sm:size-18 sm:text-3xl">
                          {l.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element -- small thumbnail from our storage
                            <img src={l.imageUrl} alt="" className="size-full object-cover" />
                          ) : (
                            <span aria-hidden="true">
                              {placeholderEmoji({
                                type: l.isKit ? 'kit' : 'standard',
                                categoryName: '',
                                name: l.name,
                              })}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex justify-between gap-2">
                            <Link
                              href={l.href as Route}
                              onClick={hide}
                              className="line-clamp-2 text-sm font-semibold hover:text-brand-700"
                            >
                              {l.name}
                            </Link>
                            {l.totalPaise != null && (
                              <p className="shrink-0 text-sm font-bold tabular-nums">
                                {formatInr(l.totalPaise)}
                              </p>
                            )}
                          </div>
                          {l.variant && <p className="text-xs text-ink-500">{l.variant}</p>}
                          {l.offerLabel && (
                            <p className="text-xs font-medium text-success">{l.offerLabel}</p>
                          )}
                          {l.problem && (
                            <p className="text-xs font-medium text-danger">{l.problem}</p>
                          )}
                          <div className="mt-2 flex items-center justify-between">
                            <div className="inline-flex items-center rounded-full border border-ink-300 bg-white">
                              <button
                                type="button"
                                disabled={pending || l.quantity <= 1}
                                onClick={() =>
                                  change(() => drawerQuantityAction(l.id, l.quantity - 1))
                                }
                                aria-label={format(t.cart.drawer.decrease, { name: l.name })}
                                className="grid size-8 place-items-center rounded-full text-ink-700 hover:bg-ink-100 disabled:opacity-40"
                              >
                                <MinusIcon className="size-4" />
                              </button>
                              <span className="min-w-7 text-center text-sm font-semibold tabular-nums">
                                {l.quantity}
                              </span>
                              <button
                                type="button"
                                disabled={pending || l.quantity >= l.max}
                                onClick={() =>
                                  change(() => drawerQuantityAction(l.id, l.quantity + 1))
                                }
                                aria-label={format(t.cart.drawer.increase, { name: l.name })}
                                className="grid size-8 place-items-center rounded-full text-ink-700 hover:bg-ink-100 disabled:opacity-40"
                              >
                                <PlusIcon className="size-4" />
                              </button>
                            </div>
                            <button
                              type="button"
                              disabled={pending}
                              onClick={() => change(() => drawerRemoveAction(l.id))}
                              aria-label={format(t.cart.drawer.removeItem, { name: l.name })}
                              className="grid size-8 place-items-center rounded-full text-ink-500 hover:bg-danger/10 hover:text-danger"
                            >
                              <TrashIcon className="size-4" />
                            </button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {lines.length > 0 && (
                <footer className="space-y-3 border-t border-ink-300/60 bg-white px-4 pt-4 sm:px-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
                  <FreeDeliveryBar hint={data?.freeDelivery ?? null} />
                  {data?.savingsPaise ? (
                    <p className="rounded-xl bg-success/10 px-3 py-2 text-sm font-semibold text-success">
                      {format(t.cart.savings, { amount: formatInr(data.savingsPaise) })}
                    </p>
                  ) : null}
                  {data?.totalPaise != null && (
                    <div className="flex items-baseline justify-between">
                      <span className="text-sm text-ink-700">{t.cart.total}</span>
                      <span
                        className="font-display text-2xl font-extrabold tabular-nums"
                        data-testid="drawer-total"
                      >
                        {formatInr(data.totalPaise)}
                      </span>
                    </div>
                  )}
                  <p className="text-xs text-ink-500">
                    {data?.ready ? t.cart.drawer.feesNote : t.cart.drawer.fixInCart}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <Link
                      href="/cart"
                      onClick={hide}
                      className="inline-flex h-11 items-center justify-center rounded-full border border-ink-300 bg-white text-sm font-semibold hover:border-brand-500 hover:text-brand-700"
                    >
                      {t.cart.viewCart}
                    </Link>
                    <Link
                      href={(data?.ready ? '/checkout' : '/cart') as Route}
                      onClick={hide}
                      className="inline-flex h-11 items-center justify-center rounded-full bg-brand-600 text-sm font-semibold text-white shadow-sm hover:bg-brand-700"
                      data-testid="drawer-checkout"
                    >
                      {t.cart.checkout}
                    </Link>
                  </div>
                </footer>
              )}
            </aside>
          </div>,
          document.body,
        )}
    </>
  );
}

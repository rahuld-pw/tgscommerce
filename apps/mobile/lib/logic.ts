/**
 * Pure helpers (no React Native imports) so they can be unit-tested with Vitest.
 */

export type AppMode = 'customer' | 'store' | 'agent';
export interface Grant {
  role: string;
  locationId: string | null;
}

const STORE_ROLES = ['store_staff', 'store_manager'];
const ADMIN_ROLES = ['central_admin', 'super_admin'];

/** Which modes a signed-in user may switch to. Everyone can shop. */
export function availableModes(roles: readonly Grant[]): AppMode[] {
  const has = (list: string[]) => roles.some((r) => list.includes(r.role));
  const modes: AppMode[] = ['customer'];
  if (has(STORE_ROLES) || has(ADMIN_ROLES)) modes.push('store');
  if (roles.some((r) => r.role === 'delivery_agent')) modes.push('agent');
  return modes;
}

/** The mode to open in: the saved one if still allowed, else staff mode first for staff. */
export function initialMode(saved: string | null, roles: readonly Grant[]): AppMode {
  const modes = availableModes(roles);
  if (saved && (modes as string[]).includes(saved)) return saved as AppMode;
  if (modes.includes('agent') && !modes.includes('store')) return 'agent';
  if (modes.includes('store') && !roles.some((r) => ADMIN_ROLES.includes(r.role))) return 'store';
  return 'customer';
}

/** What the customer's pickup QR encodes (same as the web, apps/web/lib/order-format.ts). */
export const pickupQrPayload = (shipmentNo: string, code: string) =>
  `GKPICKUP:${shipmentNo}:${code}`;

/** A scanned QR: the pickup payload, or a bare 6-digit code. */
export function parsePickupScan(raw: string): { ref: string | null; code: string } | null {
  const s = raw.trim();
  const m = /^GKPICKUP:([A-Z0-9-]{6,40}):(\d{6})$/.exec(s);
  if (m) return { ref: m[1]!, code: m[2]! };
  if (/^\d{6}$/.test(s)) return { ref: null, code: s };
  return null;
}

/** What the customer's delivery QR encodes (same as the server, D-126). */
export const deliveryQrPayload = (shipmentNo: string, code: string) =>
  `GKDELIVER:${shipmentNo}:${code}`;

/**
 * A scanned delivery QR: the code when it is for this shipment, 'other' when it belongs to
 * another delivery, null when it is not a delivery QR. A bare 6-digit code is accepted too.
 */
export function parseDeliveryScan(raw: string, shipmentNo: string): string | 'other' | null {
  const s = raw.trim();
  const m = /^GKDELIVER:([A-Z0-9/-]{1,60}):(\d{6})$/i.exec(s);
  if (m) return m[1]!.toUpperCase() === shipmentNo.toUpperCase() ? m[2]! : 'other';
  return /^\d{6}$/.test(s) ? s : null;
}

/**
 * Map a deep link or notification URL to an in-app route. Accepts `gurukulam://orders/GK-…`,
 * `https://<host>/orders/GK-…` and bare paths; anything else returns null (ignored).
 */
export function routeForUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  let path = url.trim();
  const scheme = /^[a-z][a-z0-9+.-]*:\/\/(?:[^/]*)(\/.*)?$/i.exec(path);
  if (scheme) {
    // gurukulam://orders/X parses with host "orders"; keep it as the first segment.
    const custom = /^gurukulam:\/\/(.*)$/i.exec(path);
    path = custom ? `/${custom[1]}` : (scheme[1] ?? '/');
  }
  path = path.split(/[?#]/)[0]!.replace(/\/+$/, '') || '/';
  if (/^\/orders\/GK-\d{6}-\d{5,}$/.test(path)) return path;
  if (path === '/orders' || path === '/account/orders') return '/orders';
  if (/^\/(product|kit|school|category)\/[a-z0-9-]{1,120}$/.test(path)) return path;
  if (path === '/booklists') return path;
  if (path === '/cart') return '/cart';
  if (/^\/booklists\/[0-9a-f-]{36}$/.test(path)) return path;
  const account = /^\/account\/(rewards|children|preorders)$/.exec(path);
  if (account) return `/${account[1]}`;
  if (/^\/(rewards|children|preorders)$/.test(path)) return path;
  if (/^\/agent\/[0-9a-f-]{36}$/.test(path)) return path;
  if (/^\/shipment\/[0-9a-f-]{36}$/.test(path)) return path;
  return null;
}

/** "Ready today / tomorrow / on 18 Dec" style day words from an IST date (YYYY-MM-DD). */
export function istDate(d: string | Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(typeof d === 'string' ? new Date(d.length === 10 ? `${d}T12:00:00+05:30` : d) : d);
}

export function istDateTime(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
}

/** Random idempotency key for checkout (A–Z, a–z, 0–9; 24 chars). */
export function idempotencyKey(rand: () => number = Math.random): string {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < 24; i++) s += abc[Math.floor(rand() * abc.length)];
  return s;
}

/** Normalise what the user typed as a phone number to 10 digits, or null. */
export function tenDigitPhone(input: string): string | null {
  const d = input.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

export interface ClassLevel {
  grade: number;
  label: string;
  active: boolean;
}
const builtinLabel = (g: number): string =>
  g === -2 ? 'Nursery' : g === -1 ? 'LKG' : g === 0 ? 'UKG' : g > 0 ? `Class ${g}` : `Level ${g}`;
let levels: ClassLevel[] = Array.from({ length: 15 }, (_, i) => ({
  grade: i - 2,
  label: builtinLabel(i - 2),
  active: true,
}));
let byGrade = new Map(levels.map((l) => [l.grade, l]));

/** Use the class names admins set (D-186), from `GET /catalog/classes`. */
export function setClassLevels(next: ClassLevel[]) {
  levels = [...next].sort((a, b) => a.grade - b.grade);
  byGrade = new Map(levels.map((l) => [l.grade, l]));
}
/** Classes shoppers can pick, in order. */
export const activeGrades = (): number[] => levels.filter((l) => l.active).map((l) => l.grade);
/** Class names as the web shows them (Nursery, LKG, UKG, Class 1–12 unless renamed). */
export const gradeLabel = (g: number): string => byGrade.get(g)?.label ?? builtinLabel(g);

export type PaymentMode = 'prepaid' | 'cod' | 'pay_at_store';
type PaymentOptions = {
  cod: { enabled: boolean; maxPaise: number };
  payAtStore: { enabled: boolean; maxPaise: number };
};

/**
 * Payment modes to offer (D-134): cash on delivery only for orders with a delivery, pay at the
 * store only when every item is for pickup. The server checks the same rules at checkout.
 */
export function paymentChoices(
  options: PaymentOptions | null | undefined,
  cart: { needsAddress: boolean; totalPaise: number; backorder?: boolean },
): PaymentMode[] {
  const out: PaymentMode[] = ['prepaid'];
  // Back-orders are paid online only (D-160).
  if (!options || cart.totalPaise <= 0 || cart.backorder) return out;
  if (options.cod.enabled && cart.needsAddress && cart.totalPaise <= options.cod.maxPaise)
    out.push('cod');
  if (
    options.payAtStore.enabled &&
    !cart.needsAddress &&
    cart.totalPaise <= options.payAtStore.maxPaise
  )
    out.push('pay_at_store');
  return out;
}

type ListLine = { skuId: string; quantity: number; optional: boolean; pricePaise: number };

/** Lines picked by default on a booklist: every required line. */
export const defaultBooklistPicks = (lines: readonly ListLine[]): string[] =>
  lines.filter((l) => !l.optional).map((l) => l.skuId);

/** Shown total for the picked lines (display only; the cart prices them again). */
export const pickedTotalPaise = (lines: readonly ListLine[], picked: readonly string[]): number =>
  lines.reduce((sum, l) => (picked.includes(l.skuId) ? sum + l.pricePaise * l.quantity : sum), 0);

/** "5" for 500 bp, "7.5" for 750 bp. */
export const pctFromBp = (bp: number): string =>
  bp % 100 ? (bp / 100).toFixed(1) : String(bp / 100);

/**
 * Map a shop link from marketing content (web paths such as `/c/notebooks`, `/p/<slug>`,
 * `/kits/<slug>`, `/schools/<slug>`, `/search?q=`) to an app route. Unknown paths return null.
 */
export function appRouteForSitePath(link: string): string | null {
  const [rawPath, query = ''] = link.trim().split('?', 2) as [string, string?];
  const path = rawPath.replace(/\/+$/, '') || '/';
  const slug = '([a-z0-9-]{1,120})';
  const map: [RegExp, string][] = [
    [new RegExp(`^/c/${slug}$`), '/category/$1'],
    [new RegExp(`^/p/${slug}$`), '/product/$1'],
    [new RegExp(`^/kits/${slug}$`), '/kit/$1'],
    [new RegExp(`^/schools/${slug}$`), '/school/$1'],
  ];
  for (const [re, to] of map) if (re.test(path)) return path.replace(re, to);
  if (path === '/' || path === '/schools') return '/';
  if (path === '/search') {
    const q = new URLSearchParams(query).get('q');
    return q ? `/search?q=${encodeURIComponent(q)}` : '/search';
  }
  return routeForUrl(path);
}

/** Icon name for a category, guessed from its slug (display only). */
export function categoryIcon(slug: string): string {
  const s = slug.toLowerCase();
  const rules: [RegExp, string][] = [
    [/note|copy|journal/, 'journal'],
    [/book|text|guide/, 'book'],
    [/uniform|shirt|wear|cloth/, 'shirt'],
    [/bag|bottle|lunch/, 'bag-handle'],
    [/art|craft|colou?r|paint/, 'color-palette'],
    [/pen|pencil|station|write/, 'pencil'],
    [/kit|bundle|combo/, 'cube'],
    [/shoe|sock/, 'footsteps'],
    [/geometry|math|calc/, 'calculator'],
    [/access|label|cover/, 'pricetags'],
  ];
  return rules.find(([re]) => re.test(s))?.[1] ?? 'grid';
}

const istTime = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));

/** "11 May · 09:00–12:00" for a booked delivery window (D-165), or null. */
export function windowText(start: string | null, end: string | null): string | null {
  if (!start || !end) return null;
  return `${istDate(start)} · ${istTime(start)}–${istTime(end)}`;
}

/** Drops grouped by delivery window, in the order given (the server sorts by window). */
export function groupByWindow<
  T extends { deliverySlotStart: string | null; deliverySlotEnd: string | null },
>(drops: T[]): { label: string | null; drops: T[] }[] {
  const out: { label: string | null; drops: T[] }[] = [];
  for (const d of drops) {
    const label = windowText(d.deliverySlotStart, d.deliverySlotEnd);
    const g = out.find((x) => x.label === label);
    if (g) g.drops.push(d);
    else out.push({ label, drops: [d] });
  }
  return out;
}

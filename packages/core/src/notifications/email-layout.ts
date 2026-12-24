import { type Database, schema, sql } from '@gk/db';
import { rupees } from '@gk/documents';
import { EMAIL_TEXT as E } from '@gk/i18n';
import type { EmailLayout } from '@gk/notifications';
import { getSiteBrand } from '../content/brand';
import { getSiteContent } from '../content/site-content';

const fill = (s: string, v: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''));

interface ShopInfo {
  shopName: string;
  logoUrl?: string;
  contact: { email: string; phone: string; whatsapp: string; hours: string };
}
let shopCache: { at: number; base: string; value: Promise<ShopInfo> } | null = null;

/** Shop name, logo and contact details for the email frame, cached for a minute. */
function shopInfo(db: Database, base: string): Promise<ShopInfo> {
  if (shopCache && shopCache.base === base && Date.now() - shopCache.at < 60_000)
    return shopCache.value;
  const value = Promise.all([getSiteBrand(db), getSiteContent(db)]).then(([b, c]) => ({
    shopName: b.shopName || 'Gurukulam Store',
    logoUrl: b.logo ? `${base}/brand/logo?v=${b.logo.version}` : undefined,
    contact: {
      email: c.contact.email,
      phone: c.contact.phone,
      whatsapp: c.contact.whatsapp,
      hours: c.contact.hours,
    },
  }));
  value.catch(() => (shopCache = null));
  shopCache = { at: Date.now(), base, value };
  return value;
}

const BUTTONS: [RegExp, keyof typeof E.buttons][] = [
  [/^payment\.link$/, 'pay'],
  [/^cart\./, 'cart'],
  [/^help\./, 'help'],
  [/^bulk\./, 'quote'],
  [/^(wishlist|stock)\./, 'product'],
];
const MAX_ITEMS = 8;

/**
 * What the HTML email shows around the template text (D-185): the shop's logo, a large code
 * box, the code's QR, key facts, the items in the order or parcel, a button and help details.
 */
export async function emailLayout(
  db: Database,
  input: {
    templateKey: string;
    payload: Record<string, unknown>;
    vars: Record<string, string>;
    appUrl: string;
    image?: { src: string; alt: string };
  },
): Promise<EmailLayout> {
  const { templateKey: key, payload: p, vars } = input;
  const base = input.appUrl.replace(/\/$/, '');
  const shop = await shopInfo(db, base);
  const orderNo = typeof p.orderNo === 'string' ? p.orderNo : null;
  const shipmentId = typeof p.shipmentId === 'string' ? p.shipmentId : null;
  const isPickupCode = key === 'pickup.code';
  const isDeliveryCode = key === 'delivery.otp';

  const facts: { label: string; value: string }[] = [];
  for (const k of ['orderNo', 'shipmentNo', 'storeName', 'collectBy', 'amount'] as const) {
    const v = vars[k];
    if (!v) continue;
    if (k === 'shipmentNo' && !shipmentId) continue;
    facts.push({ label: E.facts[k], value: k === 'amount' ? `Rs ${v}` : v });
  }

  let items: EmailLayout['items'];
  if (orderNo) {
    const rows = (await db.execute(
      shipmentId
        ? sql`select oi.product_name, oi.sku_title, si.quantity::int as qty,
                 round(oi.line_total_paise::numeric * si.quantity / greatest(oi.quantity, 1))::int as amount
            from ${schema.shipmentItems} si join ${schema.orderItems} oi on oi.id = si.order_item_id
           where si.shipment_id = ${shipmentId} order by oi.created_at, oi.id`
        : sql`select oi.product_name, oi.sku_title, oi.quantity::int as qty, oi.line_total_paise::int as amount
            from ${schema.orderItems} oi join ${schema.orders} o on o.id = oi.order_id
           where o.order_no = ${orderNo} order by oi.created_at, oi.id`,
    )) as unknown as { product_name: string; sku_title: string; qty: number; amount: number }[];
    const [order] = shipmentId
      ? []
      : ((await db.execute(sql`
          select total_paise::int as total from ${schema.orders} where order_no = ${orderNo}`)) as unknown as {
          total: number;
        }[]);
    if (rows.length)
      items = {
        title: shipmentId ? E.shipmentItems : E.items,
        heading: E.itemHeading,
        rows: rows.slice(0, MAX_ITEMS).map((r) => ({
          name:
            r.sku_title && r.sku_title !== 'Default' && r.sku_title !== r.product_name
              ? `${r.product_name} (${r.sku_title})`
              : r.product_name,
          qty: Number(r.qty),
          amount: `Rs ${rupees(Number(r.amount))}`,
        })),
        more: rows.length > MAX_ITEMS ? fill(E.more, { n: rows.length - MAX_ITEMS }) : undefined,
        total: order ? { label: E.total, value: `Rs ${rupees(Number(order.total))}` } : undefined,
      };
  }

  const kind = BUTTONS.find(([re]) => re.test(key))?.[1] ?? (orderNo ? 'order' : 'open');
  const c = shop.contact;
  const help = [
    c.email && fill(E.helpEmail, { email: c.email }),
    c.phone && fill(E.helpPhone, { phone: c.phone }),
    c.whatsapp && fill(E.helpWhatsapp, { whatsapp: c.whatsapp }),
    c.hours && fill(E.helpHours, { hours: c.hours }),
  ].filter((x): x is string => !!x);
  if (orderNo) help.push(E.helpReply);

  return {
    shopName: shop.shopName,
    logoUrl: shop.logoUrl,
    preheader: orderNo ? fill(E.order, { orderNo }) : undefined,
    code:
      vars.code && (isPickupCode || isDeliveryCode)
        ? { label: isPickupCode ? E.pickupCode : E.deliveryCode, value: vars.code }
        : undefined,
    image: input.image
      ? { ...input.image, caption: isPickupCode ? E.pickupQr : E.deliveryQr }
      : undefined,
    facts,
    items,
    button: vars.link
      ? { href: vars.link, label: fill(E.buttons[kind], { shop: shop.shopName }) }
      : undefined,
    help: help.length ? { title: E.helpTitle, lines: help } : undefined,
    footer: [
      fill(E.footerWhy, { shop: shop.shopName }),
      fill(E.footerPrefs, { url: `${base}/account` }),
    ],
  };
}

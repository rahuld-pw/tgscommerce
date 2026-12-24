/**
 * Minimal mustache: `{{name}}` is replaced by the variable (missing → empty). No sections,
 * no partials: templates are edited by admins, so nothing in them can run code.
 */
const VAR = /\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g;

export function render(template: string, vars: Record<string, string>): string {
  return template.replace(VAR, (_, k: string) => vars[k] ?? '');
}

const ESC: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!);

/** Variable names in order of first appearance (WhatsApp body_1…n, MSG91 flow vars). */
export function templateVars(template: string): string[] {
  const out: string[] = [];
  for (const m of template.matchAll(VAR)) if (!out.includes(m[1]!)) out.push(m[1]!);
  return out;
}

/** What the email layout shows around the template text (all optional). */
export interface EmailLayout {
  shopName?: string;
  /** https URL of the shop logo. */
  logoUrl?: string;
  /** A short line above the heading, e.g. "Order GK-261224-00001". */
  preheader?: string;
  /** A pickup or delivery code, shown large. */
  code?: { label: string; value: string };
  /** An https image under the text (the code's QR). */
  image?: { src: string; alt: string; caption?: string };
  /** Key facts: order number, store, collect-by date, amount. */
  facts?: { label: string; value: string }[];
  /** Items in the order or shipment. */
  items?: {
    title: string;
    heading: { item: string; qty: string; amount: string };
    rows: { name: string; qty: number; amount: string }[];
    more?: string;
    total?: { label: string; value: string };
  };
  button?: { href: string; label: string };
  /** Help line under the card: contact details. */
  help?: { title: string; lines: string[] };
  /** Small print: why they got it, where to change preferences. */
  footer?: string[];
}

const C = {
  brand: '#9f4b09',
  ink: '#1c1917',
  muted: '#6f6863',
  line: '#eae3da',
  page: '#f6f1ea',
  soft: '#fbf7f2',
};
const httpsOnly = (u?: string) => (u && /^https:\/\/[^\s"<>]+$/.test(u) ? u : null);

/**
 * A branded HTML email from a text template (D-185): variables are escaped, paragraphs from
 * blank lines, bare https links made clickable. Table layout and inline styles, so it renders in
 * Gmail, Outlook and phone mail apps; it reads fine with images off.
 */
export function renderEmailHtml(
  template: string,
  vars: Record<string, string>,
  title: string,
  layout: EmailLayout = {},
) {
  const e = escapeHtml;
  const safe: Record<string, string> = {};
  for (const [k, v] of Object.entries(vars)) safe[k] = e(v);
  const text = render(e(template), safe);
  const paras = text
    .split(/\n{2,}/)
    .map((p) =>
      p
        .replace(
          /(https:\/\/[^\s<]+)/g,
          `<a href="$1" style="color:${C.brand};word-break:break-all">$1</a>`,
        )
        .replace(/\n/g, '<br>'),
    )
    .map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${C.ink}">${p}</p>`)
    .join('');
  const shop = e(layout.shopName || 'Gurukulam Store');
  const logo = httpsOnly(layout.logoUrl);
  const head = logo
    ? `<img src="${e(logo)}" alt="${shop}" height="40" style="display:block;height:40px;max-width:200px;border:0">`
    : `<span style="font-size:20px;font-weight:700;color:${C.brand};letter-spacing:.2px">${shop}</span>`;

  const code = layout.code
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px"><tr><td align="center" style="background:${C.soft};border:1px dashed ${C.brand};border-radius:12px;padding:16px">
        <div style="font-size:12px;text-transform:uppercase;letter-spacing:1px;color:${C.muted}">${e(layout.code.label)}</div>
        <div style="font-family:ui-monospace,Menlo,Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:${C.ink};padding-top:6px">${e(layout.code.value)}</div>
      </td></tr></table>`
    : '';
  const imgSrc = httpsOnly(layout.image?.src);
  const image =
    imgSrc && layout.image
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr><td align="center">
        <img src="${e(imgSrc)}" alt="${e(layout.image.alt)}" width="200" height="200" style="display:block;width:200px;height:200px;border:0">
        ${layout.image.caption ? `<div style="font-size:12px;color:${C.muted};padding-top:6px">${e(layout.image.caption)}</div>` : ''}
      </td></tr></table>`
      : '';
  const facts = layout.facts?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border:1px solid ${C.line};border-radius:12px;border-collapse:separate">${layout.facts
        .map(
          (f, i) =>
            `<tr><td style="padding:10px 14px;font-size:13px;color:${C.muted};${i ? `border-top:1px solid ${C.line};` : ''}">${e(f.label)}</td><td align="right" style="padding:10px 14px;font-size:14px;font-weight:600;color:${C.ink};${i ? `border-top:1px solid ${C.line};` : ''}">${e(f.value)}</td></tr>`,
        )
        .join('')}</table>`
    : '';
  const it = layout.items;
  const items =
    it && it.rows.length
      ? `<div style="font-size:13px;font-weight:700;color:${C.ink};margin:0 0 8px">${e(it.title)}</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border-collapse:collapse">
        <tr><td style="padding:6px 0;font-size:12px;color:${C.muted};border-bottom:1px solid ${C.line}">${e(it.heading.item)}</td><td align="center" style="padding:6px 0;font-size:12px;color:${C.muted};border-bottom:1px solid ${C.line}">${e(it.heading.qty)}</td><td align="right" style="padding:6px 0;font-size:12px;color:${C.muted};border-bottom:1px solid ${C.line}">${e(it.heading.amount)}</td></tr>
        ${it.rows
          .map(
            (r) =>
              `<tr><td style="padding:8px 8px 8px 0;font-size:14px;color:${C.ink};border-bottom:1px solid ${C.line}">${e(r.name)}</td><td align="center" style="padding:8px 4px;font-size:14px;color:${C.ink};border-bottom:1px solid ${C.line}">${r.qty}</td><td align="right" style="padding:8px 0;font-size:14px;color:${C.ink};border-bottom:1px solid ${C.line};white-space:nowrap">${e(r.amount)}</td></tr>`,
          )
          .join('')}
        ${it.more ? `<tr><td colspan="3" style="padding:8px 0;font-size:13px;color:${C.muted}">${e(it.more)}</td></tr>` : ''}
        ${it.total ? `<tr><td colspan="2" style="padding:10px 0 0;font-size:14px;font-weight:700;color:${C.ink}">${e(it.total.label)}</td><td align="right" style="padding:10px 0 0;font-size:15px;font-weight:700;color:${C.ink};white-space:nowrap">${e(it.total.value)}</td></tr>` : ''}
      </table>`
      : '';
  const href = httpsOnly(layout.button?.href);
  const button =
    href && layout.button
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 8px"><tr><td style="border-radius:999px;background:${C.brand}">
        <a href="${e(href)}" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px">${e(layout.button.label)}</a>
      </td></tr></table>`
      : '';
  const help = layout.help?.lines.length
    ? `<tr><td style="padding:18px 28px 0;font-size:13px;line-height:1.6;color:${C.muted}"><strong style="color:${C.ink}">${e(layout.help.title)}</strong><br>${layout.help.lines.map(e).join('<br>')}</td></tr>`
    : '';
  const footer = (layout.footer ?? [])
    .map((l) => `<div style="padding-top:4px">${e(l)}</div>`)
    .join('');
  const pre = layout.preheader
    ? `<div style="font-size:12px;text-transform:uppercase;letter-spacing:1px;color:${C.muted};margin:0 0 6px">${e(layout.preheader)}</div>`
    : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${e(title)}</title></head>
<body style="margin:0;padding:0;background:${C.page};font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${C.ink}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${e(title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.page}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
<tr><td style="padding:0 4px 14px">${head}</td></tr>
<tr><td style="background:#ffffff;border-radius:16px;border-top:4px solid ${C.brand};padding:28px;box-shadow:0 1px 3px rgba(28,25,23,.06)">
${pre}<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${C.ink}">${e(title)}</h1>
${paras}${code}${image}${facts}${items}${button}
</td></tr>
${help}
<tr><td style="padding:16px 28px 0;font-size:12px;line-height:1.5;color:${C.muted}">${footer}<div style="padding-top:8px">${shop}</div></td></tr>
</table></td></tr></table></body></html>`;
}

/** Remove secrets (codes) from provider error text before it is stored or logged. */
export function redact(text: string, secrets: (string | null | undefined)[]): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join('******');
  return out.slice(0, 500);
}

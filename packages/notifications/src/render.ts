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

/**
 * Simple HTML email from a text template: variables are escaped, paragraphs from blank lines,
 * bare https links made clickable.
 */
export function renderEmailHtml(template: string, vars: Record<string, string>, title: string) {
  const safe: Record<string, string> = {};
  for (const [k, v] of Object.entries(vars)) safe[k] = escapeHtml(v);
  const text = render(escapeHtml(template), safe);
  const paras = text
    .split(/\n{2,}/)
    .map((p) => p.replace(/(https:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\n/g, '<br>'))
    .map((p) => `<p style="margin:0 0 12px">${p}</p>`)
    .join('');
  return `<!doctype html><html><body style="font-family:system-ui,sans-serif;color:#1c1917;line-height:1.5"><div style="max-width:560px;margin:0 auto;padding:16px"><h1 style="font-size:18px;color:#9f4b09">${escapeHtml(title)}</h1>${paras}<p style="font-size:12px;color:#6f6863">Gurukulam Store</p></div></body></html>`;
}

/** Remove secrets (codes) from provider error text before it is stored or logged. */
export function redact(text: string, secrets: (string | null | undefined)[]): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join('******');
  return out.slice(0, 500);
}

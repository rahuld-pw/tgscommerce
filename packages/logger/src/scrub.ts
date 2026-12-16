/**
 * Scrub error-report events (Sentry) before they leave the process: no cookies, auth headers,
 * cart tokens, request bodies or IPs, and no codes or tokens in URLs (handoff `?code=`, payment
 * callbacks). Dependency-free so the browser bundle can use it too (`@gk/logger/scrub`).
 */
interface ScrubbableEvent {
  request?: {
    url?: string;
    query_string?: unknown;
    cookies?: unknown;
    headers?: Record<string, string>;
    data?: unknown;
  };
  user?: { id?: string | number; [key: string]: unknown };
  breadcrumbs?: { data?: Record<string, unknown> }[];
}

const SECRET_PARAM =
  /([?&](?:code|token|otp|key|secret|signature|razorpay_signature|razorpay_payment_id)=)[^&#]*/gi;
const SECRET_HEADER = /^(authorization|cookie|set-cookie|x-cart-token|x-real-ip|x-forwarded-for)$/i;

export function scrubUrl(url: string): string {
  return url.replace(SECRET_PARAM, '$1[redacted]');
}

export function scrubEvent<E extends ScrubbableEvent>(event: E): E {
  const r = event.request;
  if (r) {
    delete r.cookies;
    delete r.data;
    if (r.headers)
      for (const k of Object.keys(r.headers)) if (SECRET_HEADER.test(k)) delete r.headers[k];
    if (typeof r.url === 'string') r.url = scrubUrl(r.url);
    if (typeof r.query_string === 'string')
      r.query_string = scrubUrl(`?${r.query_string}`).slice(1);
    else delete r.query_string;
  }
  if (event.user) event.user = event.user.id === undefined ? {} : { id: event.user.id };
  for (const b of event.breadcrumbs ?? []) {
    if (b.data && typeof b.data.url === 'string') b.data.url = scrubUrl(b.data.url);
  }
  return event;
}

import type { Instrumentation } from 'next';

/**
 * Server error reporting (Sentry), only when SENTRY_DSN is set; otherwise nothing is loaded.
 * Events are scrubbed of cookies, tokens and codes (`@gk/logger/scrub`, D-101).
 */
const dsn = process.env.SENTRY_DSN;

export async function register() {
  if (!dsn) return;
  const [Sentry, { scrubEvent }] = await Promise.all([
    import('@sentry/nextjs'),
    import('@gk/logger/scrub'),
  ]);
  Sentry.init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
    release: process.env.APP_VERSION || undefined,
    tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? 0),
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    beforeSend: (event) => scrubEvent(event),
    beforeSendTransaction: (event) => scrubEvent(event),
  });
}

export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (!dsn) return;
  const Sentry = await import('@sentry/nextjs');
  Sentry.captureRequestError(...args);
};

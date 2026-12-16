/**
 * Browser error reporting, only when NEXT_PUBLIC_SENTRY_DSN is set at build time; the SDK is
 * loaded lazily so pages without it pay nothing. Reports go through our own /api/monitoring
 * tunnel, so the CSP keeps connect-src 'self' and ad blockers do not drop them (D-101).
 */
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  void Promise.all([import('@sentry/nextjs'), import('@gk/logger/scrub')]).then(
    ([Sentry, { scrubEvent }]) =>
      Sentry.init({
        dsn,
        tunnel: '/api/monitoring',
        environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
        release: process.env.NEXT_PUBLIC_APP_VERSION || undefined,
        tracesSampleRate: 0,
        dataCollection: {
          userInfo: false,
          cookies: false,
          httpHeaders: false,
          httpBodies: [],
          urlQueryParams: false,
        },
        beforeSend: (event) => scrubEvent(event),
      }),
  );
}

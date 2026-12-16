/** Report a handled error to Sentry when it is configured (D-101); a no-op otherwise. */
export async function reportError(err: unknown, tags: Record<string, string> = {}): Promise<void> {
  if (!process.env.SENTRY_DSN) return;
  const Sentry = await import('@sentry/nextjs');
  Sentry.captureException(err, { tags });
}

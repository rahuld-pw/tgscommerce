import { describe, expect, it } from 'vitest';
import { sentryTunnelTarget } from '../server/sentry-tunnel';

const DSN = 'https://abc123@o1.ingest.sentry.io/4507';
const env = (dsn: unknown) => `${JSON.stringify({ dsn, sent_at: 'x' })}\n{"type":"event"}\n{}`;

describe('sentryTunnelTarget', () => {
  it('forwards envelopes for the configured project', () => {
    expect(sentryTunnelTarget(env(DSN), DSN)).toBe(
      'https://o1.ingest.sentry.io/api/4507/envelope/',
    );
  });

  it('refuses other hosts, projects, or no DSN', () => {
    expect(sentryTunnelTarget(env('https://k@evil.test/4507'), DSN)).toBeNull();
    expect(sentryTunnelTarget(env('https://abc123@o1.ingest.sentry.io/999'), DSN)).toBeNull();
    expect(sentryTunnelTarget(env(undefined), DSN)).toBeNull();
    expect(sentryTunnelTarget('not json\n{}', DSN)).toBeNull();
    expect(sentryTunnelTarget(env(DSN), 'not a url')).toBeNull();
  });
});

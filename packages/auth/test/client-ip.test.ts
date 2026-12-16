import { describe, expect, it } from 'vitest';
import { clientIpFromHeaders } from '../src';

const h = (o: Record<string, string>) => new Headers(o);

describe('clientIpFromHeaders', () => {
  it('prefers X-Real-IP set by the platform or proxy', () => {
    expect(
      clientIpFromHeaders(h({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '1.2.3.4' })),
    ).toBe('203.0.113.7');
  });
  it('uses the last X-Forwarded-For hop, not a client-supplied first entry', () => {
    expect(clientIpFromHeaders(h({ 'x-forwarded-for': '6.6.6.6, 198.51.100.2' }))).toBe(
      '198.51.100.2',
    );
  });
  it('ignores values that are not IP addresses', () => {
    expect(
      clientIpFromHeaders(h({ 'x-real-ip': 'evil', 'x-forwarded-for': 'also-evil' })),
    ).toBeNull();
    expect(clientIpFromHeaders(h({ 'x-forwarded-for': '2001:db8::1' }))).toBe('2001:db8::1');
    expect(clientIpFromHeaders(h({}))).toBeNull();
  });
});

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deviceOf, funnelReport, isBotAgent, recordFunnelStep } from '../src';
import type { AdminContext } from '../src';
import { actor, db, handle } from './helpers';

let admin: AdminContext;
const now = new Date('2031-03-04T10:00:00+05:30');
const range = { from: '2031-03-04', to: '2031-03-04' };
const sid = () => randomUUID().replaceAll('-', '');

beforeAll(async () => {
  admin = await actor('admin@penpencil.test');
});
afterAll(() => handle.close());

describe('shopping funnel (D-192)', () => {
  it('tells devices and bots apart', () => {
    expect(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile/15E148')).toBe('phone');
    expect(deviceOf('Mozilla/5.0 (Linux; Android 14; SM-X200) AppleWebKit')).toBe('tablet');
    expect(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120')).toBe('desktop');
    expect(isBotAgent('Googlebot/2.1')).toBe(true);
    expect(isBotAgent('WhatsApp/2.23')).toBe(true);
    expect(isBotAgent(null)).toBe(true);
    expect(isBotAgent('Mozilla/5.0 (iPhone)')).toBe(false);
  });

  it('counts each session once per step and finds the biggest drop', async () => {
    const steps = ['visit', 'product', 'cart', 'checkout', 'paid'] as const;
    // 10 visits; 8 view a product; 6 add to cart; 2 check out; 2 pay.
    const reach = [10, 8, 6, 2, 2];
    for (let i = 0; i < 10; i++) {
      const id = sid();
      for (let k = 0; k < steps.length; k++)
        if (i < reach[k]!)
          await recordFunnelStep(db, {
            sessionId: id,
            step: steps[k]!,
            device: i % 2 ? 'phone' : 'app',
            now,
          });
    }
    const id = sid();
    expect(
      await recordFunnelStep(db, { sessionId: id, step: 'visit', device: 'desktop', now }),
    ).toBe(true);
    expect(
      await recordFunnelStep(db, { sessionId: id, step: 'visit', device: 'desktop', now }),
    ).toBe(false);
    expect(
      await recordFunnelStep(db, { sessionId: 'short', step: 'visit', device: 'desktop', now }),
    ).toBe(false);

    const r = await funnelReport(admin, range);
    expect(r.steps.map((s) => s.sessions)).toEqual([11, 8, 6, 2, 2]);
    expect(r.biggestDrop).toBe('checkout');
    expect(r.byDevice.find((d) => d.device === 'app')!.visit).toBe(5);
    const phone = await funnelReport(admin, range, { device: 'phone' });
    expect(phone.steps[0]!.sessions).toBe(5);
  });
});

import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import {
  cancelMessageCampaign,
  getMessageCampaign,
  messageAudienceCount,
  runMessageCampaigns,
  saveMessageCampaign,
  scheduleMessageCampaign,
  testMessageCampaign,
} from '../src';
import type { AdminContext } from '../src';
import { actor, db, handle } from './helpers';

let admin: AdminContext;
const schoolId = randomUUID();

async function parent(opts: { marketing: boolean; grade?: number; orderedAt?: string }) {
  const id = randomUUID();
  await db.insert(schema.profiles).values({
    id,
    phone: `+9195${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
    email: `camp-${id.slice(0, 8)}@example.test`,
    fullName: 'Camp Parent',
    marketingSmsConsent: opts.marketing,
  });
  if (opts.grade != null)
    await db
      .insert(schema.studentProfiles)
      .values({ userId: id, name: 'Kid', schoolId, grade: opts.grade });
  return id;
}

beforeAll(async () => {
  admin = await actor('admin@penpencil.test');
  await db.insert(schema.schools).values({
    id: schoolId,
    name: `Campaign School ${schoolId.slice(0, 6)}`,
    slug: `camp-${schoolId.slice(0, 8)}`,
    city: 'Campaignpur',
  });
});
afterAll(() => handle.close());

const sent = async (userId: string, key = 'campaign.message') =>
  (
    (await db.execute(sql`
      select count(*)::int as n from notifications where user_id = ${userId} and template_key = ${key}`)) as unknown as {
      n: number;
    }[]
  )[0]!.n;

describe('campaigns (D-189)', () => {
  it('reaches only consenting parents in the group, once each', async () => {
    const yes = await parent({ marketing: true, grade: 5 });
    const noConsent = await parent({ marketing: false, grade: 5 });
    const otherClass = await parent({ marketing: true, grade: 6 });
    const segment = { schoolId, grade: 5 };
    expect(await messageAudienceCount(admin, segment)).toBe(1);
    expect(await messageAudienceCount(admin, { schoolId })).toBe(2);
    expect(
      await messageAudienceCount(admin, { city: 'campaignpur', notOrderedSince: '2026-01-01' }),
    ).toBe(2);

    const { id } = await saveMessageCampaign(admin, {
      name: 'Class 5 list reminder',
      title: 'Your Class 5 list is ready',
      message: 'Order the full list in one tap.',
      path: '/booklists',
      channels: ['sms', 'email'],
      segment,
    });
    expect(await testMessageCampaign(admin, id, ['sms', 'email'])).toBeGreaterThan(0);
    await expect(testMessageCampaign(admin, id, ['push'])).rejects.toThrow(/linked provider/);

    const future = new Date(Date.now() + 3_600_000);
    await scheduleMessageCampaign(admin, id, future);
    expect(
      (await runMessageCampaigns(db, { now: new Date(), linked: ['sms', 'email'] })).queued,
    ).toBe(0);
    const r = await runMessageCampaigns(db, {
      now: new Date(future.getTime() + 1000),
      linked: ['sms', 'email'],
    });
    expect(r.queued).toBe(1);
    expect(await sent(yes)).toBeGreaterThan(0);
    expect(await sent(noConsent)).toBe(0);
    expect(await sent(otherClass)).toBe(0);
    const c = await getMessageCampaign(admin, id);
    expect(c.status).toBe('sent');
    expect(c.recipients).toBe(1);

    // A sent campaign cannot be edited or sent again.
    await expect(scheduleMessageCampaign(admin, id, null)).rejects.toThrow(/cannot be changed/);
    const again = await runMessageCampaigns(db, {
      now: new Date(future.getTime() + 5000),
      linked: ['sms'],
    });
    expect(again.queued).toBe(0);
  });

  it('can be cancelled before it goes out', async () => {
    const { id } = await saveMessageCampaign(admin, {
      name: 'Cancelled',
      title: 'x',
      message: 'y',
      path: '/',
      channels: ['email'],
      segment: { hasChildren: true },
    });
    await scheduleMessageCampaign(admin, id, new Date(Date.now() + 60_000));
    await cancelMessageCampaign(admin, id);
    expect((await getMessageCampaign(admin, id)).status).toBe('cancelled');
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import {
  activePopups,
  type AdminContext,
  deleteMarketingItem,
  DomainError,
  homeMarketing,
  savePopup,
  saveHeroSlide,
  saveSponsoredProduct,
} from '../src';
import { actor, db, handle } from './helpers';

// Far from the seeded offer calendar, so only this file's rows are live.
const NOW = new Date('2031-06-10T10:00:00+05:30');
const H = 3600_000;
let admin: AdminContext;
let manager: AdminContext;
let productId = '';
let campaignId = '';
const created: { kind: 'slide' | 'sponsored' | 'popup'; id: string }[] = [];

beforeAll(async () => {
  admin = await actor('admin@gurukulam.test');
  manager = await actor('manager.gk-blr-n@gurukulam.test');
  const [p] = (await db.execute(
    sql`select p.id from products p where p.status = 'active' and p.type = 'standard'
         and exists (select 1 from skus s where s.product_id = p.id and s.active) order by p.slug limit 1`,
  )) as unknown as { id: string }[];
  productId = p!.id;
  const [c] = await db
    .insert(schema.offerCampaigns)
    .values({ name: `Marketing test ${Date.now()}`, active: true })
    .returning();
  campaignId = c!.id;
  await db.insert(schema.offerTiers).values({
    campaignId,
    startsAt: new Date(NOW.getTime() - 24 * H),
    endsAt: new Date(NOW.getTime() + 24 * H),
    discountType: 'percent',
    value: 1500,
    label: null,
  });
});
afterAll(async () => {
  for (const c of created) await deleteMarketingItem(admin, c.kind, c.id).catch(() => undefined);
  await db.delete(schema.offerCampaigns).where(sql`id = ${campaignId}`);
  await handle.close();
});

describe('marketing', () => {
  it('only admins may manage marketing content', async () => {
    await expect(saveHeroSlide(manager, { title: 'Nope' })).rejects.toBeInstanceOf(DomainError);
  });

  it('rejects links that leave the site', async () => {
    for (const link of ['https://evil.example', '//evil.example', 'javascript:alert(1)'])
      await expect(saveHeroSlide(admin, { title: 'Bad', link })).rejects.toThrow();
  });

  it('shows live slides with their offer tier and product, and sponsored products', async () => {
    const offer = await saveHeroSlide(admin, {
      title: 'Back to school',
      link: '/c/stationery',
      offerCampaignId: campaignId,
      productId,
      sort: 1,
    });
    const plain = await saveHeroSlide(admin, { title: 'Plain', sort: 0 });
    const future = await saveHeroSlide(admin, {
      title: 'Later',
      startsAt: new Date(NOW.getTime() + H),
    });
    const sponsored = await saveSponsoredProduct(admin, { productId, sponsor: 'Acme' });
    created.push(
      { kind: 'slide', id: offer.id },
      { kind: 'slide', id: plain.id },
      { kind: 'slide', id: future.id },
      { kind: 'sponsored', id: sponsored.id },
    );

    const m = await homeMarketing(db, { now: NOW });
    const ids = m.slides.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining([plain.id, offer.id]));
    expect(ids).not.toContain(future.id);
    expect(ids.indexOf(plain.id)).toBeLessThan(ids.indexOf(offer.id));
    const s = m.slides.find((x) => x.id === offer.id)!;
    expect(s.offer?.label).toBe('15% off');
    expect(s.product?.id).toBe(productId);
    expect(m.sponsored.find((x) => x.id === productId)?.sponsor).toBe('Acme');

    // Once the offer ends, a slide that promotes it is hidden.
    const after = await homeMarketing(db, { now: new Date(NOW.getTime() + 48 * H) });
    expect(after.slides.map((x) => x.id)).not.toContain(offer.id);

    const audit = (await db.execute(
      sql`select count(*)::int as n from audit_logs where action = 'hero_slide.create' and entity_id = ${offer.id}`,
    )) as unknown as { n: number }[];
    expect(audit[0]!.n).toBe(1);
  });

  it('filters pop-ups by audience, page and window', async () => {
    const guests = await savePopup(admin, {
      name: 'Guests home',
      title: 'Welcome!',
      couponCode: 'hello10',
      audience: 'guests',
      pages: 'home',
      priority: 5,
      active: true,
    });
    const everyone = await savePopup(admin, {
      name: 'All pages',
      title: 'Sponsored pick',
      productId,
      pages: 'all',
      active: true,
      ctaLabel: 'Shop',
      link: '/c/books',
    });
    const off = await savePopup(admin, { name: 'Draft', title: 'Draft', pages: 'all' });
    created.push(
      { kind: 'popup', id: guests.id },
      { kind: 'popup', id: everyone.id },
      { kind: 'popup', id: off.id },
    );
    await expect(savePopup(admin, { name: 'x', title: 'x', ctaLabel: 'Go' })).rejects.toThrow();

    const home = await activePopups(db, { page: 'home', signedIn: false, now: NOW });
    expect(home.map((p) => p.id)).toEqual([guests.id, everyone.id]);
    expect(home[0]!.couponCode).toBe('HELLO10');
    expect(home[1]!.product?.id).toBe(productId);
    const shopSignedIn = await activePopups(db, { page: 'shop', signedIn: true, now: NOW });
    expect(shopSignedIn.map((p) => p.id)).toEqual([everyone.id]);
  });
});

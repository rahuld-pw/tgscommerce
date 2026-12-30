import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sid } from '@gk/seed';
import { sql } from '@gk/db';
import {
  addToCart,
  type AdminContext,
  type CartOwner,
  getProductDetail,
  listProducts,
  upsertKit,
  upsertProduct,
  upsertSku,
  viewCart,
} from '../src';
import { actor, db, handle } from './helpers';

const tag = randomUUID().slice(0, 8);
const slug = `kit-only-ruler-${tag}`;
const kitSlug = `kit-only-set-${tag}`;
const owner: CartOwner = { guestToken: `kit-only-${tag}` };
let admin: AdminContext;
let productId = '';
let skuId = '';
let kitSkuId = '';

const catId = async (s: string) =>
  (
    (await db.execute(sql`select id::text from categories where slug = ${s}`)) as unknown as {
      id: string;
    }[]
  )[0]!.id;

beforeAll(async () => {
  admin = await actor('catalog@penpencil.test');
  const p = await upsertProduct(admin, {
    name: `Kit-only ruler ${tag}`,
    slug,
    status: 'active',
    categoryId: await catId('stationery'),
    gstRateBp: 1200,
    grades: [3],
    schoolIds: [sid('school-blr-north')],
    kitOnly: true,
  });
  productId = p.id;
  const s = await upsertSku(admin, {
    productId,
    skuCode: `KO-${tag}`,
    title: '30 cm',
    mrpPaise: 5_000,
    pricePaise: 4_000,
  });
  skuId = s.id;
  const k = await upsertKit(admin, {
    name: `Geometry set ${tag}`,
    slug: kitSlug,
    status: 'active',
    categoryId: await catId('kits'),
    skuCode: `KO-KIT-${tag}`,
    gstRateBp: 1200,
    stockMode: 'virtual',
    pricingMode: 'fixed',
    fixedPricePaise: 9_000,
    components: [{ skuId, quantity: 1 }],
  });
  kitSkuId = k.skuId;
});

afterAll(async () => {
  await db.execute(sql`delete from carts where guest_token = ${owner.guestToken}`);
  await handle.close();
});

describe('kit-only products (D-204)', () => {
  it('is hidden from listings and search but keeps its page, pointing to its kits', async () => {
    const listed = await listProducts(db, { q: `ruler ${tag}`, pageSize: 60 });
    expect(listed.items.map((i) => i.slug)).not.toContain(slug);
    const byIds = await listProducts(db, { ids: [productId] });
    expect(byIds.items).toHaveLength(0);
    const d = await getProductDetail(db, slug);
    expect(d.kitOnly).toBe(true);
    expect(d.inKits).toEqual([{ name: `Geometry set ${tag}`, slug: kitSlug }]);
  });

  it('cannot go in the cart on its own, but the kit can', async () => {
    await expect(
      addToCart(db, owner, { skuId, quantity: 1, fulfilment: 'delivery' }),
    ).rejects.toMatchObject({ code: 'kit_only' });
    await expect(
      addToCart(db, owner, { skuId: kitSkuId, quantity: 1, fulfilment: 'delivery' }),
    ).resolves.toBeTruthy();
  });

  it('marks a line added before the switch as unavailable', async () => {
    await upsertProduct(admin, {
      id: productId,
      name: `Kit-only ruler ${tag}`,
      slug,
      status: 'active',
      categoryId: await catId('stationery'),
      gstRateBp: 1200,
      kitOnly: false,
    });
    expect((await getProductDetail(db, slug)).kitOnly).toBe(false);
    await addToCart(db, owner, { skuId, quantity: 1, fulfilment: 'delivery' });
    await db.execute(sql`update products set kit_only = true where id = ${productId}`);
    const cart = await viewCart(db, owner, { pincode: '560001' });
    const line = cart.lines.find((l) => l.skuId === skuId);
    expect(line?.problem).toBe('inactive');
  });
});

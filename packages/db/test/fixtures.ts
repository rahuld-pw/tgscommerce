import { randomUUID } from 'node:crypto';
import { createDb, schema, type Database } from '../src';
import { testDatabaseUrl } from '../src/testing';

export function testDb() {
  return createDb(testDatabaseUrl('db'), { max: 4 });
}

let pinSeq = 0;
/** Minimal fixture: two stores, a category, an active and a draft product, users with roles. */
export async function makeFixture(db: Database) {
  const tag = randomUUID().slice(0, 8);
  const pincode = String(560100 + (pinSeq++ % 800)).padStart(6, '0');
  await db
    .insert(schema.pincodes)
    .values({ pincode, city: 'Testcity', district: 'Test', state: 'Karnataka' })
    .onConflictDoNothing();

  const [storeA, storeB] = await db
    .insert(schema.locations)
    .values([
      {
        type: 'school_store',
        code: `A-${tag}`,
        name: 'Store A',
        addressLine: 'x',
        city: 'Testcity',
        state: 'Karnataka',
        pincode,
      },
      {
        type: 'school_store',
        code: `B-${tag}`,
        name: 'Store B',
        addressLine: 'x',
        city: 'Testcity',
        state: 'Karnataka',
        pincode,
      },
    ])
    .returning();

  const [cat] = await db
    .insert(schema.categories)
    .values({ name: 'Cat', slug: `cat-${tag}`, path: `cat-${tag}` })
    .returning();
  const [active, draft] = await db
    .insert(schema.products)
    .values([
      {
        name: `Active ${tag}`,
        slug: `active-${tag}`,
        categoryId: cat!.id,
        hsnCode: '4901',
        gstRateBp: 0,
        status: 'active',
      },
      {
        name: `Draft ${tag}`,
        slug: `draft-${tag}`,
        categoryId: cat!.id,
        hsnCode: '4901',
        gstRateBp: 0,
        status: 'draft',
      },
    ])
    .returning();
  const [sku] = await db
    .insert(schema.skus)
    .values({
      productId: active!.id,
      skuCode: `SKU-${tag}`,
      title: 'Std',
      mrpPaise: 1000,
      pricePaise: 900,
    })
    .returning();

  const mkUser = async (name: string) => {
    const [p] = await db
      .insert(schema.profiles)
      .values({ id: randomUUID(), fullName: `${name} ${tag}` })
      .returning();
    return p!.id;
  };
  const customerA = await mkUser('Customer A');
  const customerB = await mkUser('Customer B');
  const staffA = await mkUser('Staff A');
  const managerB = await mkUser('Manager B');
  const admin = await mkUser('Admin');
  await db.insert(schema.userRoles).values([
    { userId: staffA, role: 'store_staff', locationId: storeA!.id },
    { userId: managerB, role: 'store_manager', locationId: storeB!.id },
    { userId: admin, role: 'central_admin' },
  ]);

  await db.insert(schema.addresses).values([
    {
      userId: customerA,
      name: 'A',
      phone: '+919900000011',
      line1: 'x',
      city: 'Testcity',
      state: 'Karnataka',
      pincode,
    },
    {
      userId: customerB,
      name: 'B',
      phone: '+919900000012',
      line1: 'x',
      city: 'Testcity',
      state: 'Karnataka',
      pincode,
    },
  ]);
  await db.insert(schema.inventoryLevels).values([
    { skuId: sku!.id, locationId: storeA!.id, onHand: 10 },
    { skuId: sku!.id, locationId: storeB!.id, onHand: 20 },
  ]);

  return {
    tag,
    pincode,
    storeA: storeA!,
    storeB: storeB!,
    category: cat!,
    active: active!,
    draft: draft!,
    sku: sku!,
    customerA,
    customerB,
    staffA,
    managerB,
    admin,
  };
}

/** Drizzle wraps driver errors; match the regex against the message or its cause. */
export async function expectDbError(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  try {
    await promise;
  } catch (e) {
    const err = e as Error & { cause?: Error };
    const text = `${err.message}\n${err.cause?.message ?? ''}`;
    if (!pattern.test(text))
      throw new Error(`Expected error matching ${pattern}, got: ${text}`, { cause: e });
    return;
  }
  throw new Error(`Expected error matching ${pattern}, but the operation succeeded`);
}

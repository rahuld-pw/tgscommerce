import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAppAuthProvider } from '@gk/auth';
import { sql } from '@gk/db';
import {
  type AdminContext,
  autoSlug,
  createLocation,
  createStaffAccount,
  DomainError,
  getUser,
  grantRole,
  removeUser,
} from '../src';
import { actor, db, handle } from './helpers';

let superAdmin: AdminContext;
let central: AdminContext;
const identity = createAppAuthProvider({ db, pepper: 'p'.repeat(40), deliver: async () => {} });
const stamp = Date.now().toString(36);
const email = (n: string) => `t2-${n}-${stamp}@example.test`;

async function rejects(p: Promise<unknown>, code: string) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(DomainError);
  expect((err as DomainError).code).toBe(code);
}

beforeAll(async () => {
  superAdmin = await actor('admin@gurukulam.test');
  central = await actor('catalog@gurukulam.test');
});
afterAll(async () => {
  await db.execute(sql`delete from offer_campaigns where name = ${`t2-${stamp}`}`);
  await db.execute(sql`delete from profiles where email like ${`t2-%-${stamp}@example.test`}`);
  await db.execute(sql`delete from locations where name like ${`T2 ${stamp}%`}`);
  await db.execute(sql`delete from pincodes where pincode = '799999'`);
  await handle.close();
});

describe('locations', () => {
  it('adds a school store with a pickup area and a generated code', async () => {
    const loc = await createLocation(superAdmin, {
      type: 'school_store',
      name: `T2 ${stamp} Campus`,
      addressLine: '1 School Road',
      city: 'Agartala',
      state: 'Tripura',
      pincode: '799999',
    });
    expect(loc.code).toMatch(/^GK-AGA-T/);
    expect(loc.pickupEnabled).toBe(true);
    expect(Object.keys(loc.pickupHours)).toContain('mon');
    const areas = (await db.execute(
      sql`select mode, city from location_service_areas where location_id = ${loc.id}`,
    )) as unknown as { mode: string; city: string }[];
    expect(areas).toEqual([{ mode: 'pickup', city: 'Agartala' }]);
    const second = await createLocation(superAdmin, {
      type: 'central_warehouse',
      name: `T2 ${stamp} Campus`,
      addressLine: '2 School Road',
      city: 'Agartala',
      state: 'Tripura',
      pincode: '799999',
    });
    expect(second.code).toBe(`${loc.code}-2`);
    expect(second.pickupEnabled).toBe(false);
  });

  it('is for super admins', async () => {
    await rejects(
      createLocation(central, {
        type: 'school_store',
        name: `T2 ${stamp} No`,
        addressLine: 'x',
        city: 'Agartala',
        state: 'Tripura',
        pincode: '799999',
      }),
      'forbidden',
    );
  });
});

describe('slugs', () => {
  it('makes a free slug from the name', async () => {
    const [p] = (await db.execute(sql`select slug, name from products limit 1`)) as unknown as {
      slug: string;
      name: string;
    }[];
    const s = await autoSlug(central, 'product', p!.slug.replace(/-/g, ' '));
    expect(s).not.toBe(p!.slug);
    expect(s.startsWith(p!.slug)).toBe(true);
    expect(await autoSlug(central, 'category', `Fresh ${stamp} Things`)).toBe(
      `fresh-${stamp}-things`,
    );
  });
});

describe('removing users', () => {
  it('deletes an account with no history', async () => {
    const { userId } = await createStaffAccount(central, identity, {
      email: email('plain'),
      fullName: 'Plain',
    });
    expect(await removeUser(central, userId)).toBe('deleted');
    await rejects(getUser(central, userId), 'not_found');
  });

  it('anonymises an account that records point at', async () => {
    const { userId } = await createStaffAccount(superAdmin, identity, {
      email: email('kept'),
      fullName: 'Kept Person',
      password: 'a-long-password-123',
    });
    await grantRole(superAdmin, { userId, role: 'central_admin' });
    await db.execute(
      sql`insert into offer_campaigns (name, created_by) values (${`t2-${stamp}`}, ${userId})`,
    );
    await rejects(removeUser(central, userId), 'forbidden'); // admins: super admins only
    expect(await removeUser(superAdmin, userId)).toBe('anonymised');
    const [row] = (await db.execute(
      sql`select email, phone, full_name, is_blocked,
        (select count(*)::int from user_roles where user_id = p.id) as roles,
        (select count(*)::int from user_credentials where user_id = p.id) as creds
        from profiles p where id = ${userId}`,
    )) as unknown as Record<string, unknown>[];
    expect(row).toEqual({
      email: null,
      phone: null,
      full_name: null,
      is_blocked: true,
      roles: 0,
      creds: 0,
    });
  });

  it('never removes yourself or the last super admin', async () => {
    await rejects(removeUser(superAdmin, superAdmin.actor.userId), 'forbidden');
  });
});

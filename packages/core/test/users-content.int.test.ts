import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAppAuthProvider, verifyPassword } from '@gk/auth';
import { sql } from '@gk/db';
import {
  type AdminContext,
  completeSignup,
  createStaffAccount,
  DomainError,
  getSiteContent,
  getUser,
  grantRole,
  listUsers,
  revokeRole,
  saveSiteContent,
  setStaffPassword,
  setUserBlocked,
} from '../src';
import { actor, db, handle, loc } from './helpers';

let superAdmin: AdminContext;
let central: AdminContext;
let manager: AdminContext;
const identity = createAppAuthProvider({ db, pepper: 'p'.repeat(40), deliver: async () => {} });
const stamp = Date.now().toString(36);
const email = (n: string) => `t-${n}-${stamp}@example.test`;

async function rejects(p: Promise<unknown>, code: string) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(DomainError);
  expect((err as DomainError).code).toBe(code);
}

let savedContent: unknown;
beforeAll(async () => {
  superAdmin = await actor('admin@gurukulam.test');
  central = await actor('catalog@gurukulam.test');
  manager = await actor('manager.gk-blr-n@gurukulam.test');
  const [row] = (await db.execute(
    sql`select value from settings where key = 'site_content'`,
  )) as unknown as { value: unknown }[];
  savedContent = row?.value ?? null;
});
afterAll(async () => {
  if (savedContent === null) await db.execute(sql`delete from settings where key = 'site_content'`);
  else
    await db.execute(
      sql`update settings set value = ${JSON.stringify(savedContent)}::jsonb where key = 'site_content'`,
    );
  await db.execute(sql`delete from profiles where email like ${`t-%-${stamp}@example.test`}`);
  await handle.close();
});

describe('users and roles', () => {
  it('creates a staff account with a password and grants a store role', async () => {
    const { userId, created } = await createStaffAccount(central, identity, {
      email: email('staff'),
      fullName: 'Test Staff',
      phone: '',
      password: 'long-enough-password',
    });
    expect(created).toBe(true);
    const [cred] = (await db.execute(
      sql`select password_hash from user_credentials where user_id = ${userId}`,
    )) as unknown as { password_hash: string }[];
    expect(await verifyPassword('long-enough-password', cred!.password_hash)).toBe(true);

    await grantRole(central, { userId, role: 'store_staff', locationId: loc('store-blr-north') });
    const u = await getUser(central, userId);
    expect(u.roles.map((r) => [r.role, r.locationCode])).toEqual([['store_staff', 'GK-BLR-N']]);
    expect(u.hasPassword).toBe(true);

    await rejects(
      grantRole(central, { userId, role: 'store_staff', locationId: loc('store-blr-north') }),
      'conflict',
    );
    const [audit] = (await db.execute(
      sql`select count(*)::int as n from audit_logs where entity_id = ${userId} and action in ('user.created', 'staff.role_granted')`,
    )) as unknown as { n: number }[];
    expect(audit!.n).toBe(2);

    const list = await listUsers(central, { q: 'Test Staff', role: 'staff' });
    expect(list.rows.some((r) => r.id === userId)).toBe(true);
    const byLocation = await listUsers(central, { locationId: loc('store-blr-north') });
    expect(byLocation.rows.some((r) => r.id === userId)).toBe(true);
    const customers = await listUsers(central, { role: 'customers', q: 'Test Staff' });
    expect(customers.rows.some((r) => r.id === userId)).toBe(false);
  });

  it('needs a location for store roles and none for admin roles', async () => {
    const { userId } = await createStaffAccount(superAdmin, identity, {
      email: email('loc'),
      fullName: 'Location Check',
    });
    await expect(grantRole(superAdmin, { userId, role: 'store_manager' })).rejects.toThrow();
    await expect(
      grantRole(superAdmin, { userId, role: 'central_admin', locationId: loc('cwh-blr') }),
    ).rejects.toThrow();
    // A warehouse is a location too.
    await grantRole(superAdmin, { userId, role: 'store_manager', locationId: loc('cwh-blr') });
    expect((await getUser(superAdmin, userId)).roles[0]?.locationType).toBe('central_warehouse');
  });

  it('keeps admin roles for super admins and protects against lock-out', async () => {
    const { userId } = await createStaffAccount(superAdmin, identity, {
      email: email('admin'),
      fullName: 'Second Admin',
    });
    await rejects(grantRole(central, { userId, role: 'central_admin' }), 'forbidden');
    const grantId = await grantRole(superAdmin, { userId, role: 'central_admin' });
    await rejects(revokeRole(central, grantId), 'forbidden');
    await rejects(setUserBlocked(central, userId, true), 'forbidden');
    await rejects(
      setStaffPassword(central, identity, userId, 'another-long-password'),
      'forbidden',
    );
    await rejects(
      createStaffAccount(central, identity, {
        email: email('admin'),
        fullName: 'Second Admin',
        password: 'take-over-password',
      }),
      'forbidden',
    );
    await revokeRole(superAdmin, grantId);

    const own = (await getUser(superAdmin, superAdmin.actor.userId)).roles.find(
      (r) => r.role === 'super_admin',
    )!;
    await rejects(revokeRole(superAdmin, own.id), 'forbidden');
    await rejects(setUserBlocked(superAdmin, superAdmin.actor.userId, true), 'forbidden');
  });

  it('blocks and unblocks an account', async () => {
    const { userId } = await createStaffAccount(central, identity, {
      email: email('block'),
      fullName: 'Block Me',
    });
    await setUserBlocked(central, userId, true);
    expect((await getUser(central, userId)).isBlocked).toBe(true);
    await setUserBlocked(central, userId, false);
    expect((await getUser(central, userId)).isBlocked).toBe(false);
  });

  it('is for admins only', async () => {
    await rejects(listUsers(manager), 'forbidden');
    await rejects(
      createStaffAccount(manager, identity, { email: email('nope'), fullName: 'Nope' }),
      'forbidden',
    );
  });
});

describe('site content', () => {
  it('saves contact and business details and dates a changed policy', async () => {
    const now = new Date('2027-02-01T10:00:00+05:30');
    const saved = await saveSiteContent(
      central,
      {
        footerBlurb: 'Books and kits for every Gurukulam class.',
        contact: { email: 'Help@Example.test', phone: '+91 80 1234 5678' },
        business: { entity: 'Gurukulam Supplies Pvt Ltd', gstin: '29abcde1234f1z5' },
        policies: { shipping: { body: 'We ship in 3 days.' } },
      },
      now,
    );
    expect(saved.contact.email).toBe('help@example.test');
    expect(saved.business.gstin).toBe('29ABCDE1234F1Z5');
    expect(saved.policies.shipping.updated).toBe('2027-02-01');
    expect(saved.policies.returns.updated).toBe('');

    // Unchanged text keeps its date.
    const again = await saveSiteContent(
      central,
      { ...saved, footerBlurb: 'Changed' },
      new Date('2027-03-01T10:00:00+05:30'),
    );
    expect(again.policies.shipping.updated).toBe('2027-02-01');
    expect((await getSiteContent(db)).footerBlurb).toBe('Changed');
  });

  it('rejects bad values and non-admins', async () => {
    await rejects(saveSiteContent(central, { business: { gstin: 'nope' } }), 'invalid');
    await rejects(saveSiteContent(manager, {}), 'forbidden');
  });
});

describe('customer sign-up', () => {
  it('stores the name and the student once', async () => {
    const id = await identity.createUser({ email: email('signup') });
    const [school] = (await db.execute(
      sql`select id::text from schools where active limit 1`,
    )) as unknown as { id: string }[];
    const details = {
      fullName: 'Asha Parent',
      studentName: 'Ravi',
      schoolId: school!.id,
      grade: 4,
      acceptTerms: true as const,
    };
    expect(await completeSignup(db, id.userId, details)).toEqual({
      newName: true,
      studentAdded: true,
    });
    // Signing up again with the same email does not overwrite the name or add Ravi twice.
    expect(await completeSignup(db, id.userId, { ...details, fullName: 'Someone Else' })).toEqual({
      newName: false,
      studentAdded: false,
    });
    const [p] = (await db.execute(
      sql`select full_name, (select count(*)::int from student_profiles s where s.user_id = profiles.id) as students from profiles where id = ${id.userId}`,
    )) as unknown as { full_name: string; students: number }[];
    expect(p).toEqual({ full_name: 'Asha Parent', students: 1 });
  });
});

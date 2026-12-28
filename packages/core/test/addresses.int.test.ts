import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import { deleteAddress, listAddresses, saveAddress, setDefaultAddress } from '../src';
import { db, handle } from './helpers';

const me = randomUUID();
const other = randomUUID();
afterAll(async () => {
  await db.execute(sql`delete from profiles where id in (${me}, ${other})`);
  await handle.close();
});

const addr = (line1: string) => ({
  name: 'Asha',
  phone: '9900000123',
  line1,
  city: 'Bengaluru',
  state: 'Karnataka',
  pincode: '560094',
});

describe('address book', () => {
  it('makes another address the default, and promotes one when the default is removed', async () => {
    const phone = () => `+9198${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    await db.insert(schema.profiles).values([
      { id: me, phone: phone() },
      { id: other, phone: phone() },
    ]);
    const a = await saveAddress(db, me, addr('1 First Street'));
    const b = await saveAddress(db, me, addr('2 Second Street'));
    expect(a.isDefault).toBe(true);
    expect(b.isDefault).toBe(false);

    await setDefaultAddress(db, me, b.id);
    let list = await listAddresses(db, me);
    expect(list.map((x) => [x.line1, x.isDefault])).toEqual([
      ['2 Second Street', true],
      ['1 First Street', false],
    ]);

    // Someone else cannot touch my addresses.
    await expect(setDefaultAddress(db, other, a.id)).rejects.toThrow(/not found/);
    await expect(deleteAddress(db, other, a.id)).rejects.toThrow(/not found/);

    await deleteAddress(db, me, b.id);
    list = await listAddresses(db, me);
    expect(list.map((x) => [x.line1, x.isDefault])).toEqual([['1 First Street', true]]);
    const [p] = (await db.execute(
      sql`select default_address_id::text as d from profiles where id = ${me}`,
    )) as unknown as { d: string | null }[];
    expect(p!.d).toBe(a.id);

    await deleteAddress(db, me, a.id);
    expect(await listAddresses(db, me)).toEqual([]);
    const [q] = (await db.execute(
      sql`select default_address_id::text as d from profiles where id = ${me}`,
    )) as unknown as { d: string | null }[];
    expect(q!.d).toBeNull();
  });
});

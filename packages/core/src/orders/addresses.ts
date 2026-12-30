import { type Database, schema, sql, withUserContext } from '@gk/db';
import { type AddressInput, addressInputSchema } from '@gk/validators';
import { invalid, notFound } from '../errors';
import { lookupPincode } from '../locations/context';

export type Address = typeof schema.addresses.$inferSelect;

/** The customer's saved addresses, default first (RLS: own rows only). */
export async function listAddresses(db: Database, userId: string): Promise<Address[]> {
  return withUserContext(db, { userId }, (tx) =>
    tx
      .select()
      .from(schema.addresses)
      .where(sql`${schema.addresses.userId} = ${userId}`)
      .orderBy(sql`${schema.addresses.isDefault} desc`, sql`${schema.addresses.createdAt} desc`),
  );
}

/** Add an address (pincode must be one we know). The first address becomes the default. */
export async function saveAddress(
  db: Database,
  userId: string,
  raw: AddressInput,
  addressId?: string | null,
): Promise<Address> {
  const input = addressInputSchema.parse(raw);
  const pin = await lookupPincode(db, input.pincode);
  if (!pin) throw invalid('we do not know this pincode yet');
  return withUserContext(db, { userId }, async (tx) => {
    const existing = await tx
      .select({ id: schema.addresses.id })
      .from(schema.addresses)
      .where(sql`${schema.addresses.userId} = ${userId}`);
    const makeDefault = input.isDefault === true || existing.length === 0;
    if (makeDefault)
      await tx
        .update(schema.addresses)
        .set({ isDefault: false })
        .where(sql`${schema.addresses.userId} = ${userId} and ${schema.addresses.isDefault}`);
    const values = {
      label: input.label,
      name: input.name,
      phone: input.phone,
      line1: input.line1,
      line2: input.line2,
      landmark: input.landmark,
      city: input.city,
      state: input.state,
      pincode: input.pincode,
      // Left out = keep the saved pin; null = remove it (D-203).
      ...(input.lat !== undefined ? { lat: input.lat, lng: input.lng ?? null } : {}),
      ...(makeDefault ? { isDefault: true } : {}),
    };
    let row: Address | undefined;
    if (addressId) {
      [row] = await tx
        .update(schema.addresses)
        .set({ ...values, updatedAt: sql`now()` })
        .where(
          sql`${schema.addresses.id} = ${addressId} and ${schema.addresses.userId} = ${userId}`,
        )
        .returning();
      if (!row) throw notFound('address');
    } else {
      [row] = await tx
        .insert(schema.addresses)
        .values({ ...values, userId })
        .returning();
    }
    if (makeDefault)
      await tx
        .update(schema.profiles)
        .set({ defaultAddressId: row!.id })
        .where(sql`${schema.profiles.id} = ${userId}`);
    return row!;
  });
}

/** Make one of the customer's addresses the default (used first at checkout). */
export async function setDefaultAddress(db: Database, userId: string, addressId: string) {
  await withUserContext(db, { userId }, async (tx) => {
    const [row] = await tx
      .select({ id: schema.addresses.id })
      .from(schema.addresses)
      .where(sql`${schema.addresses.id} = ${addressId} and ${schema.addresses.userId} = ${userId}`);
    if (!row) throw notFound('address');
    await tx
      .update(schema.addresses)
      .set({ isDefault: false })
      .where(sql`${schema.addresses.userId} = ${userId} and ${schema.addresses.isDefault}`);
    await tx
      .update(schema.addresses)
      .set({ isDefault: true, updatedAt: sql`now()` })
      .where(sql`${schema.addresses.id} = ${addressId}`);
    await tx
      .update(schema.profiles)
      .set({ defaultAddressId: addressId })
      .where(sql`${schema.profiles.id} = ${userId}`);
  });
}

/**
 * Remove a saved address. Orders keep their own copy of the address, so past orders are not
 * affected. If it was the default, the newest remaining address becomes the default.
 */
export async function deleteAddress(db: Database, userId: string, addressId: string) {
  await withUserContext(db, { userId }, async (tx) => {
    const [gone] = await tx
      .delete(schema.addresses)
      .where(sql`${schema.addresses.id} = ${addressId} and ${schema.addresses.userId} = ${userId}`)
      .returning({ isDefault: schema.addresses.isDefault });
    if (!gone) throw notFound('address');
    let next: string | null = null;
    if (gone.isDefault) {
      const [n] = await tx
        .select({ id: schema.addresses.id })
        .from(schema.addresses)
        .where(sql`${schema.addresses.userId} = ${userId}`)
        .orderBy(sql`${schema.addresses.createdAt} desc`)
        .limit(1);
      if (n) {
        next = n.id;
        await tx
          .update(schema.addresses)
          .set({ isDefault: true })
          .where(sql`${schema.addresses.id} = ${n.id}`);
      }
    }
    await tx
      .update(schema.profiles)
      .set({ defaultAddressId: next })
      .where(
        sql`${schema.profiles.id} = ${userId} and (${schema.profiles.defaultAddressId} = ${addressId} or ${schema.profiles.defaultAddressId} is null)`,
      );
  });
}

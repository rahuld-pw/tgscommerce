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

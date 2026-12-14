import { sql } from 'drizzle-orm';
import { customType, timestamp, uuid } from 'drizzle-orm/pg-core';

export const id = () =>
  uuid('id')
    .primaryKey()
    .default(sql`gen_random_uuid()`);

export const createdAt = () =>
  timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
export const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const timestamps = () => ({ createdAt: createdAt(), updatedAt: updatedAt() });

export const tstz = (name: string) => timestamp(name, { withTimezone: true });

/** Case-insensitive text (citext extension). */
export const citext = customType<{ data: string }>({ dataType: () => 'citext' });

/** Postgres full-text search vector. */
export const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

/** Six-digit Indian pincode. */
export const pincodeType = customType<{ data: string }>({ dataType: () => 'char(6)' });

/** Money in integer paise. Use bigint for aggregates only. */
export { integer as paise } from 'drizzle-orm/pg-core';

import { type Executor, sql, withServiceTx, writeAudit } from '@gk/db';
import type { GeoProvider } from '@gk/geo';
import { invalidateServiceable } from '../availability';
import { assertCan } from '../authz';
import { invalid } from '../errors';
import { invalidateServiceContexts } from '../locations/context';
import { parsePincodeDirectory, upsertPincodes } from '../locations/pincode-import';
import type { AdminContext } from './tx';

/**
 * Admins add the pincodes the shop serves (D-199). Service areas and delivery radii only cover
 * pincodes in this list, and a radius needs each pincode's coordinates. Pincodes are reference
 * data that shoppers only read, so writes use the owner connection after the permission check.
 */
export interface PincodeInput {
  pincode: string;
  city?: string | null;
  state?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export interface PincodeRowView {
  pincode: string;
  city: string;
  district: string;
  state: string;
  lat: number | null;
  lng: number | null;
}

/** Most rows one upload may hold (the full India Post file has ~19,000 pincodes). */
export const PINCODE_IMPORT_MAX = 25_000;

function changed(ctx: AdminContext, tx: Executor, action: string, after: unknown) {
  return writeAudit(tx, {
    actorType: 'user',
    actorId: ctx.actor.userId,
    action,
    entityType: 'pincode',
    after,
    ip: ctx.ip ?? null,
    userAgent: ctx.userAgent ?? null,
  });
}

function done() {
  invalidateServiceContexts();
  invalidateServiceable();
}

/**
 * Add or correct one pincode. Missing city, state or coordinates are looked up on the map
 * provider when it can; city and state are required in the end.
 */
export async function savePincode(
  ctx: AdminContext,
  input: PincodeInput,
  geo?: GeoProvider,
): Promise<PincodeRowView & { lookedUp: boolean }> {
  assertCan(ctx.actor, 'locations.write');
  const pincode = input.pincode.trim();
  if (!/^[1-9]\d{5}$/.test(pincode)) throw invalid('enter a 6-digit pincode');
  let { city, state, lat, lng } = input;
  city = city?.trim() || null;
  state = state?.trim() || null;
  if ((lat == null) !== (lng == null)) throw invalid('enter both latitude and longitude');
  if (lat != null && (lat < 6 || lat > 37.5 || lng! < 68 || lng! > 97.5))
    throw invalid('those coordinates are not in India');
  let lookedUp = false;
  if ((lat == null || !city || !state) && geo?.locatePincode) {
    const place = await geo.locatePincode(pincode);
    if (place) {
      lookedUp = true;
      if (lat == null) ({ lat, lng } = place);
      city ??= place.city;
      state ??= place.state;
    }
  }
  return withServiceTx(ctx.db, async (tx) => {
    const [known] = (await tx.execute(
      sql`select city, state, district from pincodes where pincode = ${pincode}`,
    )) as unknown as { city: string; state: string; district: string }[];
    city ??= known?.city ?? null;
    state ??= known?.state ?? null;
    if (!city || !state)
      throw invalid('city and state are needed (the map lookup did not find this pincode)');
    const district = known?.district ?? city;
    const [row] = (await tx.execute(sql`
      insert into pincodes (pincode, city, district, state, lat, lng)
      values (${pincode}, ${city}, ${district}, ${state}, ${lat ?? null}, ${lng ?? null})
      on conflict (pincode) do update set city = excluded.city, state = excluded.state,
        lat = coalesce(excluded.lat, pincodes.lat), lng = coalesce(excluded.lng, pincodes.lng)
      returning pincode, city, district, state, lat, lng`)) as unknown as PincodeRowView[];
    await changed(ctx, tx, 'pincode.save', row);
    done();
    return { ...row!, lookedUp };
  });
}

/**
 * Upload pincodes: the India Post "All India Pincode Directory" CSV, or a short file with
 * pincode, city, state, latitude, longitude columns. Existing coordinates stay when a row has none.
 */
export async function importPincodes(
  ctx: AdminContext,
  text: string,
): Promise<{ saved: number; skipped: number; withCoords: number }> {
  assertCan(ctx.actor, 'locations.write');
  const { rows, skipped } = parsePincodeDirectory(text);
  if (!rows.length) throw invalid('no pincode rows found: check the column names');
  if (rows.length > PINCODE_IMPORT_MAX)
    throw invalid(`at most ${PINCODE_IMPORT_MAX} pincodes per upload`);
  const withCoords = rows.filter((r) => r.lat != null).length;
  await withServiceTx(ctx.db, async (tx) => {
    await upsertPincodes(tx, rows);
    await changed(ctx, tx, 'pincode.import', { rows: rows.length, skipped, withCoords });
  });
  done();
  return { saved: rows.length, skipped, withCoords };
}

/** Pincodes for the admin list: search by pincode, city or state. */
export async function listPincodes(
  ctx: AdminContext,
  opts: { q?: string; limit?: number } = {},
): Promise<{ rows: PincodeRowView[]; total: number; noCoords: number }> {
  assertCan(ctx.actor, 'locations.write');
  const q = opts.q?.trim();
  const where = q
    ? sql`where pincode like ${q + '%'} or city ilike ${q + '%'} or state ilike ${q + '%'}`
    : sql``;
  const rows = (await ctx.db.execute(
    sql`select pincode, city, district, state, lat, lng from pincodes ${where}
        order by pincode limit ${opts.limit ?? 50}`,
  )) as unknown as PincodeRowView[];
  const [c] = (await ctx.db.execute(
    sql`select count(*)::int as total, count(*) filter (where lat is null)::int as no_coords
        from pincodes ${where}`,
  )) as unknown as { total: number; no_coords: number }[];
  return { rows, total: c?.total ?? 0, noCoords: c?.no_coords ?? 0 };
}

/** True when no active delivery fee rule exists, so customers cannot order delivery. */
export async function deliveryFeesMissing(db: Executor): Promise<boolean> {
  const [r] = (await db.execute(
    sql`select exists (select 1 from shipping_fee_rules where active and mode <> 'pickup') as ok`,
  )) as unknown as { ok: boolean }[];
  return !r?.ok;
}

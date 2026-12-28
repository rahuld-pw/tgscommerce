import { schema, sql } from '@gk/db';
import {
  type LocationCreate,
  locationCreateSchema,
  type LocationUpdate,
  locationUpdateSchema,
  type RadiusInput,
  radiusInputSchema,
  type ServiceAreaInput,
  serviceAreaInputSchema,
} from '@gk/validators';
import { invalidateServiceable } from '../availability';
import { invalid, notFound } from '../errors';
import { invalidateServiceContexts } from '../locations/context';
import { type AdminContext, adminTx } from './tx';

function invalidateLocations() {
  invalidateServiceContexts();
  invalidateServiceable();
}

const DEFAULT_PICKUP_HOURS = Object.fromEntries(
  (['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const).map((d) => [d, [['09:00', '18:00']]]),
) as Record<'mon', [string, string][]>;

/** `GK-BLR-…` style code from the city and name: first letters, then a number if taken. */
function codeBase(city: string, name: string) {
  const part = (s: string, n: number) =>
    s
      .normalize('NFKD')
      .toUpperCase()
      .replace(/[^A-Z0-9 ]/g, '')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.slice(0, n))
      .join('')
      .slice(0, 6);
  return ['GK', part(city, 3), part(name, 1)].filter(Boolean).join('-').slice(0, 16);
}

/**
 * Add a school store, campus or warehouse. The pincode must be a real one: it is added to the
 * pincode list (city, state as entered) if the dataset does not have it yet. A school store with
 * pickup gets a pickup service area for its city, so shoppers there can collect from it at once.
 */
export async function createLocation(ctx: AdminContext, raw: LocationCreate) {
  const input = locationCreateSchema.parse(raw);
  const row = await adminTx(ctx, 'locations.write', async (tx, audit) => {
    let code = input.code;
    if (!code) {
      const base = codeBase(input.city, input.name);
      const taken = new Set(
        (
          await tx
            .select({ code: schema.locations.code })
            .from(schema.locations)
            .where(sql`${schema.locations.code} like ${`${base}%`}`)
        ).map((r) => r.code),
      );
      code = base;
      for (let n = 2; taken.has(code); n++) code = `${base}-${n}`;
    }
    const [pin] = await tx
      .select()
      .from(schema.pincodes)
      .where(sql`${schema.pincodes.pincode} = ${input.pincode}`);
    if (!pin)
      await tx.insert(schema.pincodes).values({
        pincode: input.pincode,
        city: input.city,
        district: input.city,
        state: input.state,
      });
    const pickup = input.type === 'school_store' && input.pickupEnabled;
    const [loc] = await tx
      .insert(schema.locations)
      .values({
        type: input.type,
        code,
        name: input.name,
        addressLine: input.addressLine,
        city: input.city,
        state: input.state,
        pincode: input.pincode,
        phone: input.phone ?? null,
        lat: pin?.lat ?? null,
        lng: pin?.lng ?? null,
        pickupEnabled: pickup,
        // Editable afterwards; a store with no hours would never offer a collection slot.
        pickupHours: pickup ? DEFAULT_PICKUP_HOURS : {},
      })
      .returning();
    if (pickup)
      await tx.insert(schema.locationServiceAreas).values({
        locationId: loc!.id,
        mode: 'pickup',
        city: input.city,
        etaMinDays: 0,
        etaMaxDays: 1,
        source: 'manual',
      });
    await audit({
      action: 'location.create',
      entityType: 'location',
      entityId: loc!.id,
      after: loc,
    });
    return loc!;
  });
  invalidateLocations();
  return row;
}

export async function updateLocation(ctx: AdminContext, locationId: string, raw: LocationUpdate) {
  const patch = locationUpdateSchema.parse(raw);
  const set: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch))
    if (v !== undefined) set[k] = k === 'localDeliveryRadiusKm' && v != null ? String(v) : v;
  const row = await adminTx(ctx, 'locations.write', async (tx, audit) => {
    const [before] = await tx
      .select()
      .from(schema.locations)
      .where(sql`${schema.locations.id} = ${locationId}`)
      .for('update');
    if (!before) throw notFound('location');
    if (set.pickupEnabled === true && before.type !== 'school_store')
      throw invalid('only school stores offer pickup');
    const [after] = await tx
      .update(schema.locations)
      .set({ ...set, updatedAt: new Date() })
      .where(sql`${schema.locations.id} = ${locationId}`)
      .returning();
    await audit({
      action: 'location.update',
      entityType: 'location',
      entityId: locationId,
      before,
      after,
    });
    return after!;
  });
  invalidateLocations();
  return row;
}

/** Create or edit a manual service-area row. Radius rows are managed by materialiseRadius. */
export async function upsertServiceArea(ctx: AdminContext, raw: ServiceAreaInput) {
  const input = serviceAreaInputSchema.parse(raw);
  const t = input.target;
  const values = {
    locationId: input.locationId,
    mode: input.mode,
    pincode: t.kind === 'pincode' ? t.pincode : null,
    city: t.kind === 'city' ? t.city : null,
    state: t.kind === 'state' ? t.state : null,
    allIndia: t.kind === 'all_india',
    etaMinDays: input.etaMinDays,
    etaMaxDays: input.etaMaxDays,
    active: input.active,
    source: 'manual' as const,
  };
  const row = await adminTx(ctx, 'locations.write', async (tx, audit) => {
    const [loc] = await tx
      .select()
      .from(schema.locations)
      .where(sql`${schema.locations.id} = ${input.locationId}`);
    if (!loc) throw notFound('location');
    if (input.mode === 'pickup' && loc.type !== 'school_store')
      throw invalid('only school stores offer pickup');
    if (!input.id) {
      const [r] = await tx.insert(schema.locationServiceAreas).values(values).returning();
      await audit({
        action: 'service_area.create',
        entityType: 'location_service_area',
        entityId: r!.id,
        after: r,
      });
      return r!;
    }
    const [before] = await tx
      .select()
      .from(schema.locationServiceAreas)
      .where(sql`${schema.locationServiceAreas.id} = ${input.id}`)
      .for('update');
    if (!before) throw notFound('service area');
    if (before.source !== 'manual')
      throw invalid('radius-generated rows are regenerated, not edited');
    const [r] = await tx
      .update(schema.locationServiceAreas)
      .set({ ...values, updatedAt: new Date() })
      .where(sql`${schema.locationServiceAreas.id} = ${input.id}`)
      .returning();
    await audit({
      action: 'service_area.update',
      entityType: 'location_service_area',
      entityId: input.id,
      before,
      after: r,
    });
    return r!;
  });
  invalidateLocations();
  return row;
}

export async function deleteServiceArea(ctx: AdminContext, id: string) {
  await adminTx(ctx, 'locations.write', async (tx, audit) => {
    const [before] = await tx
      .delete(schema.locationServiceAreas)
      .where(sql`${schema.locationServiceAreas.id} = ${id}`)
      .returning();
    if (!before) throw notFound('service area');
    await audit({
      action: 'service_area.delete',
      entityType: 'location_service_area',
      entityId: id,
      before,
    });
  });
  invalidateLocations();
}

/** Drop every radius-made own-delivery row of a location and forget its radius. Manual rows stay. */
export async function clearRadius(ctx: AdminContext, locationId: string) {
  const removed = await adminTx(ctx, 'locations.write', async (tx, audit) => {
    const [loc] = await tx
      .select()
      .from(schema.locations)
      .where(sql`${schema.locations.id} = ${locationId}`)
      .for('update');
    if (!loc) throw notFound('location');
    const rows = await tx
      .delete(schema.locationServiceAreas)
      .where(
        sql`${schema.locationServiceAreas.locationId} = ${loc.id} and ${schema.locationServiceAreas.source} = 'radius'`,
      )
      .returning({ pincode: schema.locationServiceAreas.pincode });
    await tx
      .update(schema.locations)
      .set({ localDeliveryRadiusKm: null, updatedAt: new Date() })
      .where(sql`${schema.locations.id} = ${loc.id}`);
    const pincodes = rows.map((r) => r.pincode).sort();
    await audit({
      action: 'service_area.radius_clear',
      entityType: 'location',
      entityId: loc.id,
      before: { radiusKm: loc.localDeliveryRadiusKm, pincodes },
    });
    return pincodes.length;
  });
  invalidateLocations();
  return removed;
}

/**
 * Own-delivery radius → pincode rows (SPEC §4: "radius OR pincode list"). Replaces this
 * location's `radius` rows with one own_delivery row per known pincode whose centroid lies within
 * `radiusKm` of the location. Pincodes already covered by a manual own_delivery row are skipped,
 * so manual ETAs win. Requires location coordinates and pincode coordinates.
 */
export async function materialiseRadius(ctx: AdminContext, raw: RadiusInput) {
  const input = radiusInputSchema.parse(raw);
  const result = await adminTx(ctx, 'locations.write', async (tx, audit) => {
    const [loc] = await tx
      .select()
      .from(schema.locations)
      .where(sql`${schema.locations.id} = ${input.locationId}`)
      .for('update');
    if (!loc) throw notFound('location');
    if (loc.lat == null || loc.lng == null) throw invalid('set the location coordinates first');

    const removed = await tx
      .delete(schema.locationServiceAreas)
      .where(
        sql`${schema.locationServiceAreas.locationId} = ${loc.id} and ${schema.locationServiceAreas.source} = 'radius'`,
      )
      .returning({ pincode: schema.locationServiceAreas.pincode });

    const dLat = input.radiusKm / 111; // degrees of latitude per km ≈ 1/111
    const dLng = input.radiusKm / (111 * Math.cos((loc.lat * Math.PI) / 180));
    const inserted = (await tx.execute(sql`
      insert into location_service_areas (location_id, mode, pincode, eta_min_days, eta_max_days, source)
      select ${loc.id}, 'own_delivery', p.pincode, ${input.etaMinDays}, ${input.etaMaxDays}, 'radius'
      from pincodes p
      where p.lat is not null and p.lng is not null
        and p.lat between ${loc.lat - dLat} and ${loc.lat + dLat}
        and p.lng between ${loc.lng - dLng} and ${loc.lng + dLng}
        and 6371.0088 * 2 * asin(sqrt(
          power(sin(radians(p.lat - ${loc.lat}) / 2), 2) +
          cos(radians(${loc.lat})) * cos(radians(p.lat)) * power(sin(radians(p.lng - ${loc.lng}) / 2), 2)
        )) <= ${input.radiusKm}
        and not exists (select 1 from location_service_areas m
          where m.location_id = ${loc.id} and m.mode = 'own_delivery' and m.source = 'manual' and m.pincode = p.pincode)
      returning pincode`)) as unknown as { pincode: string }[];

    await tx
      .update(schema.locations)
      .set({ localDeliveryRadiusKm: String(input.radiusKm), updatedAt: new Date() })
      .where(sql`${schema.locations.id} = ${loc.id}`);
    const pincodes = inserted.map((r) => r.pincode).sort();
    await audit({
      action: 'service_area.radius',
      entityType: 'location',
      entityId: loc.id,
      before: {
        radiusKm: loc.localDeliveryRadiusKm,
        pincodes: removed.map((r) => r.pincode).sort(),
      },
      after: {
        radiusKm: input.radiusKm,
        etaMinDays: input.etaMinDays,
        etaMaxDays: input.etaMaxDays,
        pincodes,
      },
    });
    return { pincodes };
  });
  invalidateLocations();
  return result;
}

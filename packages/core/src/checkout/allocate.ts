/**
 * Checkout allocation (PLAN §E.2). Pure: decides which location fulfils each cart line and how
 * lines group into shipments. Stock numbers come from resolveAvailability (fresh); the stock
 * reservation that follows is the authority, so a plan can still fail there under a race.
 */

export type DeliveryMode = 'own_delivery' | 'courier';
export type ShipmentMode = 'pickup' | DeliveryMode;

export interface AllocLocation {
  locationId: string;
  code: string;
  name: string;
  locationType: 'central_warehouse' | 'school_store';
}

/** A location that delivers to the pincode, whatever its stock. */
export interface DeliveryLocation extends AllocLocation {
  mode: DeliveryMode;
  etaMinDays: number;
  etaMaxDays: number;
}

export interface AllocLine {
  lineId: string;
  skuId: string;
  /** Lines with the same stock key draw on the same stock (same SKU and kit selection). */
  stockKey: string;
  quantity: number;
  fulfilment: 'pickup' | 'delivery';
  pickupLocationId: string | null;
  /** Units available per location (delivery-capable and pickup locations). */
  available: ReadonlyMap<string, number>;
  /**
   * Pickup stores currently offering this line, with their ready date (IST YYYY-MM-DD). A
   * back-order offer (no stock there) already has the restock lead time in its date.
   */
  pickup: ReadonlyMap<string, { readyDate: string; backorder?: boolean }>;
  /** Value of one unit (for choosing a consolidation hub). */
  unitValuePaise: number;
  openBox: boolean;
  /** Restock lead time when the SKU may be back-ordered, else null (D-160). */
  backorderDays?: number | null;
}

export interface AllocInput {
  lines: readonly AllocLine[];
  deliveryLocations: readonly DeliveryLocation[];
  shipTogether: boolean;
  /** Days an inter-location transfer takes (consolidation ETA). */
  transferDays: number;
}

export interface PlanPart {
  lineId: string;
  skuId: string;
  quantity: number;
  shipmentKey: string;
  /** Where the stock is reserved (≠ shipment location when it travels by transfer first). */
  sourceLocationId: string;
  /** Back-ordered: nothing reserved now; held when stock arrives at the shipment location. */
  backorder?: boolean;
}

export interface PlanTransfer {
  fromLocationId: string;
  toLocationId: string;
  parts: { lineId: string; skuId: string; quantity: number }[];
}

export interface PlanShipment {
  key: string;
  mode: ShipmentMode;
  locationId: string;
  locationName: string;
  etaMinDays: number;
  etaMaxDays: number;
  awaitingTransfer: boolean;
  openBox: boolean;
  /** Pickup only: earliest ready date (IST). */
  readyDate: string | null;
  /** The back-ordered part of the order: waits for stock, no delivery fee (D-160). */
  backorder?: boolean;
}

export type AllocProblemCode = 'pickup_unavailable' | 'not_deliverable' | 'out_of_stock';

export interface AllocProblem {
  lineId: string;
  code: AllocProblemCode;
  /** Most that could be fulfilled for this line. */
  maxQuantity: number;
}

export interface AllocationPlan {
  shipTogether: boolean;
  shipments: PlanShipment[];
  parts: PlanPart[];
  transfers: PlanTransfer[];
  problems: AllocProblem[];
}

const MODE_RANK: Record<DeliveryMode, number> = { own_delivery: 0, courier: 1 };
const TYPE_RANK = { central_warehouse: 0, school_store: 1 } as const;

/** Same order as availability's compareDelivery: fastest, then own delivery, then central. */
export function compareLoc(a: DeliveryLocation, b: DeliveryLocation): number {
  return (
    a.etaMaxDays - b.etaMaxDays ||
    a.etaMinDays - b.etaMinDays ||
    MODE_RANK[a.mode] - MODE_RANK[b.mode] ||
    TYPE_RANK[a.locationType] - TYPE_RANK[b.locationType] ||
    a.code.localeCompare(b.code)
  );
}

/** IST calendar date plus whole days (YYYY-MM-DD in, YYYY-MM-DD out). Pure. */
function addDaysIso(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const tie = (a: DeliveryLocation, b: DeliveryLocation) =>
  a.etaMaxDays === b.etaMaxDays && a.etaMinDays === b.etaMinDays && a.mode === b.mode;

/** Stock still free after earlier lines in this plan took some. */
class Ledger {
  private used = new Map<string, number>();
  free(line: AllocLine, locationId: string): number {
    const k = `${line.stockKey}|${locationId}`;
    return Math.max(0, (line.available.get(locationId) ?? 0) - (this.used.get(k) ?? 0));
  }
  take(line: AllocLine, locationId: string, qty: number) {
    const k = `${line.stockKey}|${locationId}`;
    this.used.set(k, (this.used.get(k) ?? 0) + qty);
  }
}

export function allocate(input: AllocInput): AllocationPlan {
  const ledger = new Ledger();
  const parts: PlanPart[] = [];
  const problems: AllocProblem[] = [];
  const transfers: PlanTransfer[] = [];
  const shipments = new Map<string, PlanShipment>();
  const locs = [...input.deliveryLocations].sort(compareLoc);
  const locById = new Map(locs.map((l) => [l.locationId, l]));

  const shipmentFor = (
    loc: DeliveryLocation,
    opts: { awaitingTransfer?: boolean; openBox: boolean },
  ): PlanShipment => {
    const key = `${loc.mode}:${loc.locationId}`;
    let s = shipments.get(key);
    if (!s) {
      s = {
        key,
        mode: loc.mode,
        locationId: loc.locationId,
        locationName: loc.name,
        etaMinDays: loc.etaMinDays,
        etaMaxDays: loc.etaMaxDays,
        awaitingTransfer: false,
        openBox: false,
        readyDate: null,
      };
      shipments.set(key, s);
    }
    if (opts.awaitingTransfer && !s.awaitingTransfer) {
      s.awaitingTransfer = true;
      s.etaMinDays = loc.etaMinDays + input.transferDays;
      s.etaMaxDays = loc.etaMaxDays + input.transferDays;
    }
    // Open-box inspection is an own-delivery service (SPEC §9.2).
    if (opts.openBox && loc.mode === 'own_delivery') s.openBox = true;
    return s;
  };

  // 1. Pickup lines: fixed to the chosen store.
  for (const line of input.lines.filter((l) => l.fulfilment === 'pickup')) {
    const loc = line.pickupLocationId;
    const offer = loc ? line.pickup.get(loc) : undefined;
    const free = loc ? ledger.free(line, loc) : 0;
    const days = line.backorderDays ?? null;
    if (!loc || !offer || (free < line.quantity && days === null)) {
      problems.push({
        lineId: line.lineId,
        code: 'pickup_unavailable',
        maxQuantity: offer ? free : 0,
      });
      continue;
    }
    const now = Math.min(free, line.quantity);
    if (now < line.quantity) {
      // Collect what is on the shelf now; the rest waits for stock at the same store (D-160).
      // A back-order offer already carries the expected date; otherwise add the lead time.
      const readyDate = offer.backorder ? offer.readyDate : addDaysIso(offer.readyDate, days!);
      const key = `pickup:${loc}:backorder`;
      const s = shipments.get(key);
      if (s) {
        if (readyDate > (s.readyDate ?? '')) s.readyDate = readyDate;
      } else {
        shipments.set(key, {
          key,
          mode: 'pickup',
          locationId: loc,
          locationName: '',
          etaMinDays: 0,
          etaMaxDays: 0,
          awaitingTransfer: false,
          openBox: false,
          readyDate,
          backorder: true,
        });
      }
      parts.push({
        lineId: line.lineId,
        skuId: line.skuId,
        quantity: line.quantity - now,
        shipmentKey: key,
        sourceLocationId: loc,
        backorder: true,
      });
      if (now === 0) continue;
    }
    ledger.take(line, loc, now);
    const key = `pickup:${loc}`;
    const s = shipments.get(key);
    if (s) {
      if (offer.readyDate > (s.readyDate ?? '')) s.readyDate = offer.readyDate;
    } else {
      shipments.set(key, {
        key,
        mode: 'pickup',
        locationId: loc,
        locationName: '',
        etaMinDays: 0,
        etaMaxDays: 0,
        awaitingTransfer: false,
        openBox: false,
        readyDate: offer.readyDate,
      });
    }
    parts.push({
      lineId: line.lineId,
      skuId: line.skuId,
      quantity: now,
      shipmentKey: key,
      sourceLocationId: loc,
    });
  }

  const delivery = input.lines.filter((l) => l.fulfilment === 'delivery');
  if (delivery.length && locs.length === 0) {
    for (const l of delivery)
      problems.push({ lineId: l.lineId, code: 'not_deliverable', maxQuantity: 0 });
    return finish();
  }

  if (input.shipTogether && delivery.length) {
    // Lines short everywhere but back-orderable are split off; the rest ships together.
    const totalFree = (l: AllocLine) =>
      [...l.available.keys()].reduce((n, id) => n + ledger.free(l, id), 0);
    const short = delivery.filter(
      (l) => (l.backorderDays ?? null) !== null && totalFree(l) < l.quantity,
    );
    const rest = delivery.filter((l) => !short.includes(l));
    if (rest.length && !together(rest)) separate(rest);
    separate(short);
  } else {
    separate(delivery);
  }
  return finish();

  function backorderShipment(loc: DeliveryLocation, days: number, openBox: boolean) {
    const key = `${loc.mode}:${loc.locationId}:backorder`;
    let s = shipments.get(key);
    if (!s) {
      s = {
        key,
        mode: loc.mode,
        locationId: loc.locationId,
        locationName: loc.name,
        etaMinDays: loc.etaMinDays + days,
        etaMaxDays: loc.etaMaxDays + days,
        awaitingTransfer: false,
        openBox: false,
        readyDate: null,
        backorder: true,
      };
      shipments.set(key, s);
    } else {
      s.etaMinDays = Math.max(s.etaMinDays, loc.etaMinDays + days);
      s.etaMaxDays = Math.max(s.etaMaxDays, loc.etaMaxDays + days);
    }
    if (openBox && loc.mode === 'own_delivery') s.openBox = true;
    return s;
  }

  function finish(): AllocationPlan {
    return {
      shipTogether: input.shipTogether,
      // What can go now first; back-orders last (they get the later shipment numbers).
      shipments: [...shipments.values()].sort(
        (a, b) => Number(a.backorder ?? false) - Number(b.backorder ?? false),
      ),
      parts,
      transfers,
      problems,
    };
  }

  /** Ship-together off: best location per line, preferring locations other lines also use. */
  function separate(lines: readonly AllocLine[]) {
    const full = (l: AllocLine) =>
      locs.filter((loc) => ledger.free(l, loc.locationId) >= l.quantity);
    // How many lines each location can serve in full (for the "fewer shipments" tie-break).
    const popularity = new Map<string, number>();
    for (const l of lines)
      for (const loc of full(l))
        popularity.set(loc.locationId, (popularity.get(loc.locationId) ?? 0) + 1);
    for (const line of lines) {
      const options = full(line);
      if (options.length) {
        const best = options[0]!;
        const chosen = options
          .filter((o) => tie(o, best))
          .sort(
            (a, b) =>
              (shipments.has(`${b.mode}:${b.locationId}`) ? 1 : 0) -
                (shipments.has(`${a.mode}:${a.locationId}`) ? 1 : 0) ||
              (popularity.get(b.locationId) ?? 0) - (popularity.get(a.locationId) ?? 0) ||
              compareLoc(a, b),
          )[0]!;
        ledger.take(line, chosen.locationId, line.quantity);
        const s = shipmentFor(chosen, { openBox: line.openBox });
        parts.push({
          lineId: line.lineId,
          skuId: line.skuId,
          quantity: line.quantity,
          shipmentKey: s.key,
          sourceLocationId: chosen.locationId,
        });
        continue;
      }
      // No single location has it all: split, best locations first.
      const total = locs.reduce((n, loc) => n + ledger.free(line, loc.locationId), 0);
      const days = line.backorderDays ?? null;
      if (total < line.quantity && days === null) {
        problems.push({ lineId: line.lineId, code: 'out_of_stock', maxQuantity: total });
        continue;
      }
      if (total < line.quantity) {
        // Back-order the shortfall where restocking is usual: a central warehouse that
        // delivers here, else the best location (D-160).
        const hub = locs.find((l) => l.locationType === 'central_warehouse') ?? locs[0]!;
        const s = backorderShipment(hub, days!, line.openBox);
        parts.push({
          lineId: line.lineId,
          skuId: line.skuId,
          quantity: line.quantity - total,
          shipmentKey: s.key,
          sourceLocationId: hub.locationId,
          backorder: true,
        });
        if (total === 0) continue;
      }
      let left = Math.min(total, line.quantity);
      for (const loc of locs) {
        const take = Math.min(left, ledger.free(line, loc.locationId));
        if (take <= 0) continue;
        ledger.take(line, loc.locationId, take);
        const s = shipmentFor(loc, { openBox: line.openBox });
        parts.push({
          lineId: line.lineId,
          skuId: line.skuId,
          quantity: take,
          shipmentKey: s.key,
          sourceLocationId: loc.locationId,
        });
        left -= take;
        if (left === 0) break;
      }
    }
  }

  /** Ship-together on: one shipment, consolidating by transfer when no location has it all. */
  function together(lines: readonly AllocLine[]): boolean {
    const single = locs.find((loc) =>
      lines.every((l) => ledger.free(l, loc.locationId) >= l.quantity),
    );
    if (single) {
      for (const line of lines) {
        ledger.take(line, single.locationId, line.quantity);
        const s = shipmentFor(single, { openBox: line.openBox });
        parts.push({
          lineId: line.lineId,
          skuId: line.skuId,
          quantity: line.quantity,
          shipmentKey: s.key,
          sourceLocationId: single.locationId,
        });
      }
      return true;
    }
    // Every line must be coverable from some location at all.
    const sources = (l: AllocLine) =>
      [...l.available.keys()].filter((id) => ledger.free(l, id) > 0);
    for (const l of lines) {
      const total = sources(l).reduce((n, id) => n + ledger.free(l, id), 0);
      if (total < l.quantity) {
        // Not possible even with transfers; fall back to per-line problems.
        return false;
      }
    }
    // Hub = delivering location covering the most value on its own shelves.
    const covered = (loc: DeliveryLocation) =>
      lines.reduce(
        (v, l) => v + Math.min(l.quantity, ledger.free(l, loc.locationId)) * l.unitValuePaise,
        0,
      );
    const hub = [...locs].sort((a, b) => covered(b) - covered(a) || compareLoc(a, b))[0]!;
    const byFrom = new Map<string, PlanTransfer>();
    for (const line of lines) {
      let left = line.quantity;
      const atHub = Math.min(left, ledger.free(line, hub.locationId));
      if (atHub > 0) {
        ledger.take(line, hub.locationId, atHub);
        const s = shipmentFor(hub, { openBox: line.openBox });
        parts.push({
          lineId: line.lineId,
          skuId: line.skuId,
          quantity: atHub,
          shipmentKey: s.key,
          sourceLocationId: hub.locationId,
        });
        left -= atHub;
      }
      // Transfer the rest from other locations, fastest-delivering (closest) first.
      const others = sources(line)
        .filter((id) => id !== hub.locationId)
        .sort((a, b) => {
          const la = locById.get(a);
          const lb = locById.get(b);
          if (la && lb) return compareLoc(la, lb);
          return la ? -1 : lb ? 1 : a.localeCompare(b);
        });
      for (const from of others) {
        if (left === 0) break;
        const take = Math.min(left, ledger.free(line, from));
        if (take <= 0) continue;
        ledger.take(line, from, take);
        const s = shipmentFor(hub, { awaitingTransfer: true, openBox: line.openBox });
        parts.push({
          lineId: line.lineId,
          skuId: line.skuId,
          quantity: take,
          shipmentKey: s.key,
          sourceLocationId: from,
        });
        let t = byFrom.get(from);
        if (!t) {
          t = { fromLocationId: from, toLocationId: hub.locationId, parts: [] };
          byFrom.set(from, t);
          transfers.push(t);
        }
        t.parts.push({ lineId: line.lineId, skuId: line.skuId, quantity: take });
        left -= take;
      }
    }
    return true;
  }
}

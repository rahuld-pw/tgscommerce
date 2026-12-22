import { createHash } from 'node:crypto';
import type { AuthProvider } from '@gk/auth';
import { type Database, eq, schema, sql } from '@gk/db';
import { NOTIFICATION_TEMPLATES } from '@gk/i18n';
import { logger } from '@gk/logger';
import type { AppRole } from '@gk/validators';
import { catalogTerms, categories, GROWTH_PRODUCTS, kits, products } from './data/catalog';
import { locations, pickupHours, pincodes } from './data/geography';
import { sid } from './ids';

const rupees = (r: number) => Math.round(r * 100);

/** IST midnight of a calendar date, as a UTC instant. */
export const istMidnight = (date: string) => new Date(`${date}T00:00:00+05:30`);

/** Deterministic pseudo-random int in [min, max] for a name. */
function stableInt(name: string, min: number, max: number): number {
  const n = createHash('md5').update(name).digest().readUInt32BE(0);
  return min + (n % (max - min + 1));
}

export interface SeedOptions {
  db: Database;
  auth: AuthProvider;
  staffPassword: string;
  log?: boolean;
}

export interface SeedSummary {
  locations: number;
  skus: number;
  kits: number;
  users: Record<string, string>;
}

export async function seed({
  db,
  auth,
  staffPassword,
  log = true,
}: SeedOptions): Promise<SeedSummary> {
  const say = (msg: string) => log && logger.info(msg);

  // ---------- Geography ----------
  await db.insert(schema.pincodes).values(pincodes).onConflictDoNothing();
  say(`pincodes: ${pincodes.length}`);

  for (const loc of locations) {
    const pc = pincodes.find((p) => p.pincode === loc.pincode)!;
    const values = {
      id: sid(loc.key),
      type: loc.type,
      code: loc.code,
      name: loc.name,
      addressLine: loc.addressLine,
      city: loc.city,
      state: loc.state,
      pincode: loc.pincode,
      lat: pc.lat,
      lng: pc.lng,
      gstin: loc.gstin,
      legalName: 'Gurukulam Educational Supplies Pvt Ltd',
      pickupEnabled: loc.pickupEnabled,
      pickupHours: loc.pickupEnabled ? pickupHours : {},
      localDeliveryEnabled: loc.localDeliveryEnabled,
    };
    await db
      .insert(schema.locations)
      .values(values)
      .onConflictDoUpdate({ target: schema.locations.id, set: values });

    const areas: (typeof schema.locationServiceAreas.$inferInsert)[] = [];
    if (loc.type === 'central_warehouse') {
      areas.push({
        id: sid(`${loc.key}:courier:india`),
        locationId: values.id,
        mode: 'courier',
        allIndia: true,
        etaMinDays: 3,
        etaMaxDays: 6,
      });
      areas.push({
        id: sid(`${loc.key}:courier:state`),
        locationId: values.id,
        mode: 'courier',
        state: loc.state,
        etaMinDays: 2,
        etaMaxDays: 4,
      });
    } else {
      areas.push({
        id: sid(`${loc.key}:pickup`),
        locationId: values.id,
        mode: 'pickup',
        city: loc.city,
        etaMinDays: 0,
        etaMaxDays: 1,
      });
      for (const pin of loc.ownDeliveryPincodes) {
        areas.push({
          id: sid(`${loc.key}:own:${pin}`),
          locationId: values.id,
          mode: 'own_delivery',
          pincode: pin,
          etaMinDays: 1,
          etaMaxDays: 2,
        });
      }
      areas.push({
        id: sid(`${loc.key}:courier:state`),
        locationId: values.id,
        mode: 'courier',
        state: loc.state,
        etaMinDays: 2,
        etaMaxDays: 4,
      });
    }
    for (const a of areas) {
      await db
        .insert(schema.locationServiceAreas)
        .values(a)
        .onConflictDoUpdate({ target: schema.locationServiceAreas.id, set: a });
    }

    if (loc.school) {
      const school = {
        id: sid(loc.school.key),
        name: loc.school.name,
        slug: loc.school.slug,
        locationId: values.id,
        city: loc.city,
        board: loc.school.board,
      };
      await db
        .insert(schema.schools)
        .values(school)
        .onConflictDoUpdate({ target: schema.schools.id, set: school });
    }
  }
  say(`locations: ${locations.length}`);

  // ---------- Catalogue ----------
  const catPath = (key: string): string => {
    const c = categories.find((x) => x.key === key)!;
    return c.parent ? `${catPath(c.parent)}/${c.slug}` : c.slug;
  };
  for (const c of categories) {
    const values = {
      id: sid(`cat:${c.key}`),
      name: c.name,
      slug: c.slug,
      parentId: c.parent ? sid(`cat:${c.parent}`) : null,
      path: catPath(c.key),
      sort: c.sort,
      returnPolicy: c.returnPolicy ?? 'damaged_or_wrong',
    };
    await db
      .insert(schema.categories)
      .values(values)
      .onConflictDoUpdate({ target: schema.categories.id, set: values });
  }

  // Catalogue lists (D-123). Matched on (kind, slug): existing databases already have some.
  for (const x of catalogTerms) {
    await db
      .insert(schema.catalogTerms)
      .values({ id: sid(`term:${x.kind}:${x.slug}`), ...x, kind: x.kind as never })
      .onConflictDoNothing();
  }
  const termIdByKey = new Map(
    (await db.select().from(schema.catalogTerms)).map((x) => [`${x.kind}:${x.slug}`, x.id]),
  );
  const slugOf = (name: string) =>
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  const tagProduct = async (productId: string, keys: string[]) => {
    for (const key of keys) {
      const termId = termIdByKey.get(key);
      if (!termId) throw new Error(`seed: unknown catalogue term ${key}`);
      await db.insert(schema.productTerms).values({ productId, termId }).onConflictDoNothing();
    }
  };

  const schoolIds = locations.filter((l) => l.school).map((l) => sid(l.school!.key));
  const skuIdByKey = new Map<string, string>();
  const skuPriceByKey = new Map<string, number>();
  const skuGstByKey = new Map<string, number>();
  let skuCount = 0;

  for (const p of products) {
    const productId = sid(`product:${p.key}`);
    const values = {
      id: productId,
      type: 'standard' as const,
      status: 'active' as const,
      name: p.name,
      slug: p.key,
      description: p.description,
      categoryId: sid(`cat:${p.category}`),
      brand: p.brand ?? null,
      subject: p.subject ?? null,
      board: p.board ?? null,
      language: p.language ?? null,
      author: p.author ?? null,
      isbn: p.isbn ?? null,
      edition: p.edition ?? null,
      hsnCode: p.hsn,
      gstRateBp: p.gstBp,
      openBoxDefault: p.openBoxDefault ?? false,
      privateLabel: p.privateLabel ?? false,
      checkoutAddon: p.checkoutAddon ?? false,
      personalised: p.personalised ?? false,
    };
    await db
      .insert(schema.products)
      .values(values)
      .onConflictDoUpdate({ target: schema.products.id, set: values });
    for (const g of p.grades ?? []) {
      await db.insert(schema.productGrades).values({ productId, grade: g }).onConflictDoNothing();
    }
    await tagProduct(productId, [
      ...(p.board ? [`board:${slugOf(p.board)}`] : []),
      ...(p.subject ? [`subject:${slugOf(p.subject)}`] : []),
      ...(p.language ? [`medium:${slugOf(p.language)}`] : []),
      ...(p.tags ?? []),
    ]);
    if (p.allSchools) {
      for (const schoolId of schoolIds)
        await db
          .insert(schema.productSchools)
          .values({ productId, schoolId })
          .onConflictDoNothing();
    }
    for (const [i, s] of p.skus.entries()) {
      const skuId = sid(`sku:${s.key}`);
      const skuValues = {
        id: skuId,
        productId,
        skuCode: s.key.toUpperCase(),
        title: s.title,
        options: s.options ?? {},
        mrpPaise: rupees(s.mrp),
        pricePaise: rupees(s.price),
        weightG: s.weightG,
        sort: i,
      };
      await db
        .insert(schema.skus)
        .values(skuValues)
        .onConflictDoUpdate({ target: schema.skus.id, set: skuValues });
      skuIdByKey.set(s.key, skuId);
      skuPriceByKey.set(s.key, rupees(s.price));
      skuGstByKey.set(s.key, p.gstBp);
      skuCount++;
    }
  }

  for (const k of kits) {
    const productId = sid(`product:${k.key}`);
    const skuId = sid(`sku:${k.key}`);
    // Mixed supply: taxed at the highest component rate (DECISIONS D-019). Packed kits have
    // no components, so they carry their own rate and MRP (D-124).
    const gst = k.packed?.gstBp ?? Math.max(...k.components.map((c) => skuGstByKey.get(c.sku)!));
    const componentsTotal = k.packed
      ? rupees(k.packed.mrp)
      : k.components.reduce((sum, c) => sum + skuPriceByKey.get(c.sku)! * c.qty, 0);
    const price =
      k.pricing.mode === 'fixed'
        ? rupees(k.pricing.price)
        : Math.round((componentsTotal * (10000 - k.pricing.percentBp)) / 10000);
    const product = {
      id: productId,
      type: 'kit' as const,
      status: 'active' as const,
      name: k.name,
      slug: k.key,
      description: k.packed
        ? `Ready-packed practical kit for Class ${k.grade}, sealed and checked by the school.`
        : `Everything a Class ${k.grade} student needs for the year, curated with the school.`,
      categoryId: sid('cat:kits'),
      brand: 'Gurukulam',
      board: 'CBSE',
      hsnCode: k.packed?.hsn ?? '4901',
      gstRateBp: gst,
      openBoxDefault: true,
    };
    await db
      .insert(schema.products)
      .values(product)
      .onConflictDoUpdate({ target: schema.products.id, set: product });
    await db
      .insert(schema.productGrades)
      .values({ productId, grade: k.grade })
      .onConflictDoNothing();
    await db
      .insert(schema.productSchools)
      .values({ productId, schoolId: sid(k.school) })
      .onConflictDoNothing();
    await tagProduct(productId, k.tags ?? ['board:cbse']);
    const sku = {
      id: skuId,
      productId,
      skuCode: k.key.toUpperCase(),
      title: k.packed ? 'Packed kit' : 'Complete kit',
      mrpPaise: componentsTotal,
      pricePaise: Math.min(price, componentsTotal),
      weightG: 0,
    };
    await db
      .insert(schema.skus)
      .values(sku)
      .onConflictDoUpdate({ target: schema.skus.id, set: sku });
    const kit = {
      skuId,
      stockMode: k.stockMode,
      pricingMode: k.pricing.mode,
      kitDiscountType: k.pricing.mode === 'components_minus_discount' ? ('percent' as const) : null,
      kitDiscountValue: k.pricing.mode === 'components_minus_discount' ? k.pricing.percentBp : null,
      schoolId: sid(k.school),
      grade: k.grade,
      academicYear: '2027-28',
      contents: k.packed?.contents ?? [],
    };
    await db
      .insert(schema.kits)
      .values(kit)
      .onConflictDoUpdate({ target: schema.kits.skuId, set: kit });
    for (const [i, c] of k.components.entries()) {
      const comp = {
        id: sid(`kitc:${k.key}:${c.sku}`),
        kitSkuId: skuId,
        componentSkuId: skuIdByKey.get(c.sku)!,
        quantity: c.qty,
        optional: c.optional ?? false,
        sort: i,
      };
      await db
        .insert(schema.kitComponents)
        .values(comp)
        .onConflictDoUpdate({ target: schema.kitComponents.id, set: comp });
    }
    skuIdByKey.set(k.key, skuId);
  }
  say(`skus: ${skuCount} + kits: ${kits.length}`);

  // ---------- Users and roles ----------
  const users: Record<string, string> = {};
  async function ensureUser(
    key: string,
    input: { email?: string; phone?: string; fullName: string },
    roles: { role: AppRole; locationKey?: string }[],
  ) {
    const identity = await auth.createUser({
      email: input.email,
      phone: input.phone,
      password: input.email ? staffPassword : undefined,
    });
    await db
      .insert(schema.profiles)
      .values({
        id: identity.userId,
        email: input.email ?? null,
        phone: input.phone ?? null,
        fullName: input.fullName,
      })
      .onConflictDoUpdate({ target: schema.profiles.id, set: { fullName: input.fullName } });
    for (const r of roles) {
      await db
        .insert(schema.userRoles)
        .values({
          userId: identity.userId,
          role: r.role,
          locationId: r.locationKey ? sid(r.locationKey) : null,
        })
        .onConflictDoNothing();
    }
    users[key] = input.email ?? input.phone!;
    return identity.userId;
  }

  await ensureUser('super_admin', { email: 'admin@gurukulam.test', fullName: 'Super Admin' }, [
    { role: 'super_admin' },
  ]);
  await ensureUser(
    'central_admin',
    { email: 'catalog@gurukulam.test', fullName: 'Central Admin' },
    [{ role: 'central_admin' }],
  );
  // Warehouses pack courier parcels (Phase 7): a manager and staff, no delivery agent.
  for (const loc of locations.filter((l) => l.type === 'central_warehouse')) {
    const slug = loc.code.toLowerCase();
    await ensureUser(
      `manager:${loc.code}`,
      { email: `manager.${slug}@gurukulam.test`, fullName: `Warehouse manager ${loc.city}` },
      [{ role: 'store_manager', locationKey: loc.key }],
    );
    await ensureUser(
      `staff:${loc.code}`,
      { email: `staff.${slug}@gurukulam.test`, fullName: `Warehouse staff ${loc.city}` },
      [{ role: 'store_staff', locationKey: loc.key }],
    );
  }
  for (const loc of locations.filter((l) => l.type === 'school_store')) {
    const slug = loc.code.toLowerCase();
    await ensureUser(
      `manager:${loc.code}`,
      { email: `manager.${slug}@gurukulam.test`, fullName: `Manager ${loc.city}` },
      [{ role: 'store_manager', locationKey: loc.key }],
    );
    await ensureUser(
      `staff:${loc.code}`,
      { email: `staff.${slug}@gurukulam.test`, fullName: `Staff ${loc.city}` },
      [{ role: 'store_staff', locationKey: loc.key }],
    );
    await ensureUser(
      `agent:${loc.code}`,
      { email: `agent.${slug}@gurukulam.test`, fullName: `Agent ${loc.city}` },
      [{ role: 'delivery_agent', locationKey: loc.key }],
    );
  }
  const customerId = await ensureUser(
    'customer',
    { phone: '+919900000001', fullName: 'Asha Rao' },
    [],
  );
  const addressId = sid('address:customer:home');
  await db
    .insert(schema.addresses)
    .values({
      id: addressId,
      userId: customerId,
      label: 'Home',
      name: 'Asha Rao',
      phone: '+919900000001',
      line1: '12, 4th Cross, RMV 2nd Stage',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560094',
      isDefault: true,
    })
    .onConflictDoNothing();
  await db
    .update(schema.profiles)
    .set({ defaultAddressId: addressId })
    .where(eq(schema.profiles.id, customerId));
  await db
    .insert(schema.studentProfiles)
    .values({
      id: sid('student:customer:1'),
      userId: customerId,
      name: 'Arjun Rao',
      schoolId: sid('school-blr-north'),
      grade: 1,
      board: 'CBSE',
    })
    .onConflictDoNothing();
  say(`users: ${Object.keys(users).length}`);

  // ---------- Inventory (only on first run; the ledger is append-only) ----------
  const adminId = (await db.query.profiles.findFirst({
    where: eq(schema.profiles.email, 'admin@gurukulam.test'),
  }))!.id;
  for (const loc of locations) {
    const locationId = sid(loc.key);
    const receiptId = sid(`receipt:opening:${loc.key}`);
    const exists = await db.query.purchaseReceipts.findFirst({
      where: eq(schema.purchaseReceipts.id, receiptId),
    });
    if (exists) continue;
    await db.transaction(async (tx) => {
      await tx.insert(schema.purchaseReceipts).values({
        id: receiptId,
        locationId,
        supplierName: 'Opening stock',
        invoiceNo: `OPEN-${loc.code}`,
        receivedBy: adminId,
        notes: 'Seed opening balance',
      });
      for (const p of products) {
        if (GROWTH_PRODUCTS.has(p.key)) continue;
        for (const s of p.skus) {
          const skuId = skuIdByKey.get(s.key)!;
          let qty =
            loc.type === 'central_warehouse'
              ? stableInt(`${loc.key}:${s.key}`, 150, 300)
              : stableInt(`${loc.key}:${s.key}`, 0, 40);
          // Deliberate gaps so availability badges differ between stores.
          if (loc.key === 'store-blr-north' && s.key === 'atlas') qty = 0;
          if (loc.key === 'store-mys' && s.key.startsWith('bag-')) qty = 0;
          if (qty === 0) continue;
          await tx.insert(schema.purchaseReceiptItems).values({
            receiptId,
            skuId,
            quantity: qty,
            unitCostPaise: Math.round(skuPriceByKey.get(s.key)! * 0.7),
          });
          await tx
            .insert(schema.inventoryLevels)
            .values({
              skuId,
              locationId,
              onHand: qty,
              reorderLevel: loc.type === 'central_warehouse' ? 50 : 5,
            })
            .onConflictDoUpdate({
              target: [schema.inventoryLevels.skuId, schema.inventoryLevels.locationId],
              set: {
                onHand: sql`${schema.inventoryLevels.onHand} + ${qty}`,
                version: sql`${schema.inventoryLevels.version} + 1`,
              },
            });
          await tx.insert(schema.inventoryMovements).values({
            skuId,
            locationId,
            type: 'receipt',
            qtyOnHandDelta: qty,
            refType: 'receipt',
            refId: receiptId,
            actorType: 'system',
            reason: 'opening stock',
          });
        }
      }
    });
  }

  // Packed kits (D-124) are bought in ready-made: their own receipt, so databases seeded before
  // they existed get it too.
  for (const k of kits.filter((x) => x.packed)) {
    for (const loc of locations.filter(
      (l) => l.type === 'central_warehouse' || l.key === 'store-blr-north',
    )) {
      const receiptId = sid(`receipt:packed:${k.key}:${loc.key}`);
      const exists = await db.query.purchaseReceipts.findFirst({
        where: eq(schema.purchaseReceipts.id, receiptId),
      });
      if (exists) continue;
      const locationId = sid(loc.key);
      const skuId = skuIdByKey.get(k.key)!;
      const qty = loc.type === 'central_warehouse' ? 60 : 15;
      await db.transaction(async (tx) => {
        await tx.insert(schema.purchaseReceipts).values({
          id: receiptId,
          locationId,
          supplierName: 'Opening stock',
          invoiceNo: `OPEN-${k.key.toUpperCase()}-${loc.code}`.slice(0, 60),
          receivedBy: adminId,
          notes: 'Seed packed kits',
        });
        await tx.insert(schema.purchaseReceiptItems).values({
          receiptId,
          skuId,
          quantity: qty,
          unitCostPaise: Math.round(rupees(k.pricing.mode === 'fixed' ? k.pricing.price : 0) * 0.7),
        });
        await tx
          .insert(schema.inventoryLevels)
          .values({ skuId, locationId, onHand: qty, reorderLevel: 5 })
          .onConflictDoUpdate({
            target: [schema.inventoryLevels.skuId, schema.inventoryLevels.locationId],
            set: {
              onHand: sql`${schema.inventoryLevels.onHand} + ${qty}`,
              version: sql`${schema.inventoryLevels.version} + 1`,
            },
          });
        await tx.insert(schema.inventoryMovements).values({
          skuId,
          locationId,
          type: 'receipt',
          qtyOnHandDelta: qty,
          refType: 'receipt',
          refId: receiptId,
          actorType: 'system',
          reason: 'opening stock',
        });
      });
    }
  }

  // Own brand and add-on services (D-130): one receipt per location, first run only.
  for (const loc of locations) {
    const receiptId = sid(`receipt:growth:${loc.key}`);
    const exists = await db.query.purchaseReceipts.findFirst({
      where: eq(schema.purchaseReceipts.id, receiptId),
    });
    if (exists) continue;
    const locationId = sid(loc.key);
    await db.transaction(async (tx) => {
      await tx.insert(schema.purchaseReceipts).values({
        id: receiptId,
        locationId,
        supplierName: 'Opening stock',
        invoiceNo: `OPEN-GROWTH-${loc.code}`,
        receivedBy: adminId,
        notes: 'Seed own-brand and add-on stock',
      });
      for (const p of products.filter((x) => GROWTH_PRODUCTS.has(x.key))) {
        for (const s of p.skus) {
          const skuId = skuIdByKey.get(s.key)!;
          const qty = loc.type === 'central_warehouse' ? 400 : 120;
          await tx.insert(schema.purchaseReceiptItems).values({
            receiptId,
            skuId,
            quantity: qty,
            unitCostPaise: Math.round(skuPriceByKey.get(s.key)! * 0.45),
          });
          await tx
            .insert(schema.inventoryLevels)
            .values({ skuId, locationId, onHand: qty, reorderLevel: 20 })
            .onConflictDoUpdate({
              target: [schema.inventoryLevels.skuId, schema.inventoryLevels.locationId],
              set: {
                onHand: sql`${schema.inventoryLevels.onHand} + ${qty}`,
                version: sql`${schema.inventoryLevels.version} + 1`,
              },
            });
          await tx.insert(schema.inventoryMovements).values({
            skuId,
            locationId,
            type: 'receipt',
            qtyOnHandDelta: qty,
            refType: 'receipt',
            refId: receiptId,
            actorType: 'system',
            reason: 'opening stock',
          });
        }
      }
    });
  }

  // Pre-assemble 10 Class 8 kits at Mysuru (consumes component stock).
  const mysId = sid('store-mys');
  const kitSkuId = sid('sku:kit-mys-8');
  const assemblyId = sid('assembly:kit-mys-8:opening');
  const assembled = await db.query.kitAssemblies.findFirst({
    where: eq(schema.kitAssemblies.id, assemblyId),
  });
  if (!assembled) {
    const kitDef = kits.find((k) => k.key === 'kit-mys-8')!;
    await db.transaction(async (tx) => {
      const want = 10;
      let n = want;
      for (const c of kitDef.components) {
        const lvl = await tx.query.inventoryLevels.findFirst({
          where: (l, { and, eq: e }) =>
            and(e(l.skuId, skuIdByKey.get(c.sku)!), e(l.locationId, mysId)),
        });
        n = Math.min(n, Math.floor((lvl?.onHand ?? 0) / c.qty));
      }
      if (n <= 0) return;
      await tx
        .insert(schema.kitAssemblies)
        .values({ id: assemblyId, kitSkuId, locationId: mysId, quantity: n, actorId: adminId });
      for (const c of kitDef.components) {
        const skuId = skuIdByKey.get(c.sku)!;
        const qty = c.qty * n;
        await tx
          .update(schema.inventoryLevels)
          .set({
            onHand: sql`${schema.inventoryLevels.onHand} - ${qty}`,
            version: sql`${schema.inventoryLevels.version} + 1`,
          })
          .where(
            sql`${schema.inventoryLevels.skuId} = ${skuId} and ${schema.inventoryLevels.locationId} = ${mysId}`,
          );
        await tx.insert(schema.inventoryMovements).values({
          skuId,
          locationId: mysId,
          type: 'kit_assemble',
          qtyOnHandDelta: -qty,
          refType: 'kit_assembly',
          refId: assemblyId,
          actorType: 'system',
        });
      }
      await tx
        .insert(schema.inventoryLevels)
        .values({ skuId: kitSkuId, locationId: mysId, onHand: n, reorderLevel: 2 })
        .onConflictDoNothing();
      await tx.insert(schema.inventoryMovements).values({
        skuId: kitSkuId,
        locationId: mysId,
        type: 'kit_assemble',
        qtyOnHandDelta: n,
        refType: 'kit_assembly',
        refId: assemblyId,
        actorType: 'system',
      });
    });
  }
  say('inventory seeded');

  // ---------- Pricing configuration ----------
  const feeRules: (typeof schema.shippingFeeRules.$inferInsert)[] = [
    { id: sid('fee:pickup'), mode: 'pickup', feePaise: 0 },
    { id: sid('fee:own'), mode: 'own_delivery', feePaise: 4000, freeAbovePaise: 49900 },
    {
      id: sid('fee:courier'),
      mode: 'courier',
      weightFromG: 0,
      feePaise: 6000,
      stepG: 500,
      stepFeePaise: 3000,
      freeAbovePaise: 99900,
    },
  ];
  for (const r of feeRules)
    await db
      .insert(schema.shippingFeeRules)
      .values(r)
      .onConflictDoUpdate({ target: schema.shippingFeeRules.id, set: r });

  const earlyBird = sid('offer:early-bird-2027');
  await db
    .insert(schema.offerCampaigns)
    .values({
      id: earlyBird,
      name: 'Early-bird session sale 2027',
      description: 'Jan 20% → Feb 15% → Mar 10% → none from April',
      priority: 10,
      stackableWithCoupons: false,
    })
    .onConflictDoNothing();
  const tiers = [
    { start: '2027-01-01', end: '2027-02-01', bp: 2000, label: '20% off till 31 Jan' },
    { start: '2027-02-01', end: '2027-03-01', bp: 1500, label: '15% off till 28 Feb' },
    { start: '2027-03-01', end: '2027-04-01', bp: 1000, label: '10% off till 31 Mar' },
  ];
  for (const t of tiers) {
    await db
      .insert(schema.offerTiers)
      .values({
        id: sid(`tier:early-bird:${t.start}`),
        campaignId: earlyBird,
        startsAt: istMidnight(t.start),
        endsAt: istMidnight(t.end),
        discountType: 'percent',
        value: t.bp,
        label: t.label,
      })
      .onConflictDoNothing();
  }
  for (const cat of ['textbooks', 'kits']) {
    await db
      .insert(schema.offerScopes)
      .values({
        id: sid(`scope:early-bird:${cat}`),
        campaignId: earlyBird,
        scope: 'category',
        refId: sid(`cat:${cat}`),
      })
      .onConflictDoNothing();
  }
  const winter = sid('offer:winter-stationery-2026');
  await db
    .insert(schema.offerCampaigns)
    .values({ id: winter, name: 'Winter stationery sale', priority: 5, stackableWithCoupons: true })
    .onConflictDoNothing();
  await db
    .insert(schema.offerTiers)
    .values({
      id: sid('tier:winter:1'),
      campaignId: winter,
      startsAt: istMidnight('2026-12-01'),
      endsAt: istMidnight('2027-01-01'),
      discountType: 'percent',
      value: 1000,
      maxDiscountPaise: 10000,
      label: '10% off till 31 Dec',
    })
    .onConflictDoNothing();
  await db
    .insert(schema.offerScopes)
    .values({
      id: sid('scope:winter:stationery'),
      campaignId: winter,
      scope: 'category',
      refId: sid('cat:stationery'),
    })
    .onConflictDoNothing();

  await db
    .insert(schema.coupons)
    .values({
      id: sid('coupon:welcome50'),
      code: 'WELCOME50',
      description: '₹50 off your first order above ₹500',
      type: 'flat',
      value: 5000,
      minOrderPaise: 50000,
      startsAt: istMidnight('2026-01-01'),
      firstOrderOnly: true,
      perUserLimit: 1,
    })
    .onConflictDoNothing();
  await db
    .insert(schema.coupons)
    .values({
      id: sid('coupon:school10'),
      code: 'GURUKULAM10',
      description: '10% off for Gurukulam families (max ₹200)',
      type: 'percent',
      value: 1000,
      maxDiscountPaise: 20000,
      minOrderPaise: 0,
      startsAt: istMidnight('2026-01-01'),
      allowedSchoolIds: schoolIds,
      perUserLimit: 3,
      stackableWithOffers: false,
    })
    .onConflictDoNothing();
  await db
    .insert(schema.coupons)
    .values({
      id: sid('coupon:freeship'),
      code: 'FREESHIP',
      description: 'Free delivery',
      type: 'free_shipping',
      value: 0,
      minOrderPaise: 30000,
      startsAt: istMidnight('2026-01-01'),
    })
    .onConflictDoNothing();

  // ---------- Marketing (D-108): demo slides and sponsored picks; never overwrite edits ----------
  const slides: (typeof schema.heroSlides.$inferInsert)[] = [
    {
      id: sid('slide:winter-stationery'),
      title: 'Winter stationery sale',
      subtitle: 'Pencils, pens, crayons and geometry boxes for the new term.',
      badge: 'Limited time',
      ctaLabel: 'Shop stationery',
      link: '/c/stationery',
      theme: 'brand',
      offerCampaignId: winter,
      productId: sid('product:crayons-24'),
      sort: 0,
    },
    {
      id: sid('slide:early-bird'),
      title: 'Early-bird session sale',
      subtitle: 'Textbooks and class kits for 2027–28, cheapest in January.',
      badge: 'Session 2027',
      ctaLabel: 'Shop kits',
      link: '/c/kits',
      theme: 'accent',
      offerCampaignId: earlyBird,
      sort: 1,
    },
    {
      id: sid('slide:school-kits'),
      title: 'Your school’s list, packed in one kit',
      subtitle: 'Choose your school and class, and we gather every book and notebook.',
      ctaLabel: 'Find your school',
      link: '/schools',
      theme: 'emerald',
      productId: sid('product:school-bag'),
      sort: 2,
    },
  ];
  for (const r of slides) await db.insert(schema.heroSlides).values(r).onConflictDoNothing();
  const sponsoredPicks = ['geometry-box', 'school-bag', 'watercolours'];
  for (const [i, key] of sponsoredPicks.entries())
    await db
      .insert(schema.sponsoredProducts)
      .values({ id: sid(`sponsored:${key}`), productId: sid(`product:${key}`), sort: i })
      .onConflictDoNothing();
  // Hand-picked "frequently bought together" links (D-109); the shop adds automatic picks.
  const crossSell: [string, string][] = [
    ['pencils-hb', 'eraser'],
    ['pencils-hb', 'sharpener'],
    ['crayons-24', 'watercolours'],
    ['geometry-box', 'ruler-30'],
    ['school-bag', 'water-bottle'],
  ];
  for (const [i, [from, to]] of crossSell.entries())
    for (const [a, b] of [
      [from, to],
      [to, from],
    ] as const)
      await db
        .insert(schema.productRelations)
        .values({
          productId: sid(`product:${a}`),
          relatedProductId: sid(`product:${b}`),
          kind: 'cross_sell',
          sort: i,
        })
        .onConflictDoNothing();
  await db
    .insert(schema.marketingPopups)
    .values({
      id: sid('popup:welcome'),
      name: 'Welcome offer (example)',
      title: '₹50 off your first order',
      body: 'New here? Use the code below on any order above ₹500.',
      couponCode: 'WELCOME50',
      ctaLabel: 'Start shopping',
      link: '/search',
      theme: 'brand',
      trigger: 'delay',
      delaySeconds: 5,
      frequency: 'once',
      audience: 'guests',
      pages: 'home',
      // Pop-ups start switched off (D-108); turn it on at Admin → Marketing.
      active: false,
    })
    .onConflictDoNothing();
  say('marketing seeded');

  // ---------- Booklists, pickup times (D-128, D-129) ----------
  const lists: {
    key: string;
    school: string;
    grade: number;
    title: string;
    preorder: boolean;
    earlyBird?: { bp: number; until: string };
    items: { sku: string; qty: number; optional?: boolean; note?: string }[];
  }[] = [
    {
      key: 'blr-north-1',
      school: 'school-blr-north',
      grade: 1,
      title: 'Class 1 booklist 2027-28',
      preorder: true,
      earlyBird: { bp: 500, until: '2027-03-31' },
      items: [
        { sku: 'book-mathematics-1', qty: 1 },
        { sku: 'book-english-1', qty: 1 },
        { sku: 'book-science-1', qty: 1 },
        { sku: 'book-hindi-1', qty: 1 },
        { sku: 'notebook-unruled-96', qty: 4 },
        { sku: 'crayons-24', qty: 1 },
        { sku: 'pencils-hb', qty: 2 },
        { sku: 'eraser', qty: 1, optional: true },
        { sku: 'name-labels-40', qty: 1, optional: true, note: 'Printed with the child’s name' },
        { sku: 'covering-1', qty: 4, optional: true, note: 'One per textbook' },
      ],
    },
    {
      key: 'blr-south-5',
      school: 'school-blr-south',
      grade: 5,
      title: 'Class 5 booklist 2027-28',
      preorder: true,
      items: [
        { sku: 'book-mathematics-5', qty: 1 },
        { sku: 'book-english-5', qty: 1 },
        { sku: 'book-science-5', qty: 1 },
        { sku: 'book-hindi-5', qty: 1 },
        { sku: 'notebook-gk-long-6', qty: 1 },
        { sku: 'geometry-box', qty: 1 },
        { sku: 'pens-blue', qty: 1 },
        { sku: 'atlas', qty: 1, optional: true },
      ],
    },
  ];
  for (const l of lists) {
    const booklistId = sid(`booklist:${l.key}`);
    await db
      .insert(schema.booklists)
      .values({
        id: booklistId,
        schoolId: sid(l.school),
        grade: l.grade,
        academicYear: '2027-28',
        title: l.title,
        status: 'published',
        preorderOpen: l.preorder,
        earlyBirdBp: l.earlyBird?.bp ?? null,
        earlyBirdUntil: l.earlyBird ? istMidnight(l.earlyBird.until) : null,
        notes: 'Example list. Edit it at Admin → Booklists or upload the school’s CSV.',
      })
      .onConflictDoNothing();
    for (const [i, it] of l.items.entries()) {
      const skuId = skuIdByKey.get(it.sku);
      if (!skuId) continue;
      await db
        .insert(schema.booklistItems)
        .values({
          booklistId,
          skuId,
          quantity: it.qty,
          optional: it.optional ?? false,
          sort: i,
          note: it.note ?? null,
        })
        .onConflictDoNothing();
    }
    // The early-bird discount is an offer campaign the list owns (as saveBooklist makes it).
    if (l.earlyBird) {
      const campaignId = sid(`offer:booklist:${l.key}`);
      const pct = l.earlyBird.bp / 100;
      await db
        .insert(schema.offerCampaigns)
        .values({
          id: campaignId,
          name: `Early bird: ${l.title}`,
          description: 'Made by the booklist (D-128); edit it on the booklist page.',
          priority: 10,
        })
        .onConflictDoNothing();
      await db
        .insert(schema.offerTiers)
        .values({
          id: sid(`tier:booklist:${l.key}`),
          campaignId,
          startsAt: istMidnight('2026-12-01'),
          endsAt: istMidnight(l.earlyBird.until),
          discountType: 'percent',
          value: l.earlyBird.bp,
          label: `Early bird ${pct.toFixed(pct % 1 ? 1 : 0)}% off`,
        })
        .onConflictDoNothing();
      for (const it of l.items) {
        const skuId = skuIdByKey.get(it.sku);
        if (!skuId) continue;
        await db
          .insert(schema.offerScopes)
          .values({
            id: sid(`scope:booklist:${l.key}:${it.sku}`),
            campaignId,
            scope: 'sku',
            refId: skuId,
          })
          .onConflictDoNothing();
      }
      await db.execute(
        sql`update booklists set offer_campaign_id = ${campaignId} where id = ${booklistId} and offer_campaign_id is null`,
      );
    }
  }
  // 15-minute pickup slots, 12 families each, at the Bengaluru North store (only if unset).
  await db.execute(sql`update locations set pickup_slot_minutes = 15, pickup_slot_capacity = 12,
      daily_pack_target = 150
    where id = ${sid('store-blr-north')} and pickup_slot_minutes is null`);
  say('booklists + pickup slots seeded');

  // ---------- Settings / feature flags ----------
  const settings: [string, unknown, string][] = [
    ['reservation_ttl_minutes', 15, 'Minutes a payment-pending reservation holds stock'],
    ['cod_enabled', false, 'Cash on delivery (DECISIONS #1)'],
    ['cod_max_order_paise', 300000, 'Max order value for COD'],
    ['pickup_expiry_days', 7, 'Days before an uncollected pickup expires (DECISIONS #2)'],
    ['pickup_reminder_days', [3, 6], 'Days after ready_for_pickup to send reminders'],
    ['offer_resolution', 'best_single', 'best_single | combine (DECISIONS D-011)'],
    ['coupons_per_order', 1, 'Maximum coupons per order'],
    ['code_max_attempts', 5, 'Pickup/OTP verification attempts before lock'],
    ['code_lock_minutes', 15, 'Lock duration after too many attempts'],
    ['delivery_otp_ttl_minutes', 240, 'Delivery OTP validity'],
    ['return_window_days', 7, 'Days after delivery a customer may request a return'],
    ['consolidation_transfer_days', 2, 'Days a ship-together transfer adds to the delivery ETA'],
    // Growth features (D-131, D-134): admins change these at Admin → Shop settings.
    ['pay_at_store_enabled', true, 'Allow "pay at store" for pickup-only orders (D-134)'],
    ['pay_at_store_max_paise', 500000, 'Largest order that may be paid at the store'],
    ['loyalty_enabled', true, 'Loyalty points on delivered orders (D-131)'],
    ['loyalty_earn_bp', 100, 'Points earned per ₹100, in basis points of the order value'],
    ['loyalty_point_paise', 100, 'Value of one point in paise'],
    ['loyalty_min_redeem', 100, 'Fewest points that can be turned into a coupon'],
    ['referral_referrer_points', 100, 'Points for the parent who shared the invite'],
    ['referral_referee_points', 50, 'Points for the new family on its first delivered order'],
  ];
  for (const [key, value, description] of settings) {
    await db
      .insert(schema.settings)
      .values({ key, value: value as never, description })
      .onConflictDoNothing();
  }
  say('pricing + settings seeded');

  // ---------- Notification templates (never overwrite an admin's edits) ----------
  const templateRows: (typeof schema.notificationTemplates.$inferInsert)[] = [];
  for (const t of NOTIFICATION_TEMPLATES) {
    const slug = t.key.replace(/\./g, '_');
    const long = t.body ?? t.sms;
    const common = { key: t.key, locale: 'en', marketing: !!t.marketing, active: !t.marketing };
    templateRows.push(
      // DLT template ids are placeholders until the real ones are registered (DECISIONS D-091).
      {
        ...common,
        id: sid(`tpl:${t.key}:sms`),
        channel: 'sms',
        body: t.sms,
        providerTemplateId: `DLT-${slug}`,
      },
      {
        ...common,
        id: sid(`tpl:${t.key}:whatsapp`),
        channel: 'whatsapp',
        body: long,
        providerTemplateId: `gk_${slug}`,
      },
      {
        ...common,
        id: sid(`tpl:${t.key}:email`),
        channel: 'email',
        subject: t.subject,
        body: long,
      },
    );
    if (t.push !== false)
      templateRows.push({
        ...common,
        id: sid(`tpl:${t.key}:push`),
        channel: 'push',
        subject: t.subject,
        body: long,
      });
  }
  await db.insert(schema.notificationTemplates).values(templateRows).onConflictDoNothing();
  say(`notification templates: ${templateRows.length}`);

  return { locations: locations.length, skus: skuCount, kits: kits.length, users };
}

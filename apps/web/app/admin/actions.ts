'use server';

import { redirect } from 'next/navigation';
import type { Route } from 'next';
import {
  addProductImage,
  addProductRelation,
  adminSkuIdsByCode,
  archiveProduct,
  bulkDeleteBooklists,
  bulkDeleteProducts,
  type BulkDeleteResult,
  CSV_IMPORTERS,
  type CsvKind,
  csvKinds,
  deleteServiceArea,
  invalid,
  materialiseRadius,
  clearRadius,
  removeProductImage,
  removeProductRelation,
  setSkuActive,
  updateLocation,
  createLocation,
  upsertCategory,
  upsertKit,
  upsertProduct,
  upsertSchool,
  upsertServiceArea,
  upsertSku,
  autoSlug,
  type AdminContext,
} from '@gk/core';
import type { PickupHours } from '@gk/db/schema';
import {
  bool,
  type FormState,
  int,
  list,
  nullable,
  paise,
  percentBp,
  runAdmin,
  str,
} from '@/server/admin-action';
import { storage } from '@/server/services';
import { catalogListsChanged } from '@/server/categories';
import { format, t } from '@/lib/i18n';

/** The typed slug, or a free one made from the name when the field was left empty. */
async function slugFor(
  ctx: AdminContext,
  kind: 'category' | 'product' | 'school',
  fd: FormData,
  id?: string,
) {
  return str(fd, 'slug') ?? autoSlug(ctx, kind, str(fd, 'name') ?? '', id);
}

// ---------------------------------------------------------------- categories

export async function saveCategory(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await upsertCategory(ctx, {
      id: str(fd, 'id'),
      name: str(fd, 'name') ?? '',
      slug: await slugFor(ctx, 'category', fd, str(fd, 'id')),
      parentId: nullable(fd, 'parentId'),
      sort: int(fd, 'sort') ?? 0,
      returnWindowDays: int(fd, 'returnWindowDays') ?? 7,
      returnPolicy: (str(fd, 'returnPolicy') ?? 'damaged_or_wrong') as 'damaged_or_wrong',
      active: bool(fd, 'active'),
    });
  });
}

// ---------------------------------------------------------------- products & SKUs

function productFields(fd: FormData) {
  return {
    name: str(fd, 'name') ?? '',
    status: (str(fd, 'status') ?? 'draft') as 'draft',
    description: str(fd, 'description') ?? '',
    categoryId: str(fd, 'categoryId') ?? '',
    hsnCode: str(fd, 'hsnCode') ?? null,
    gstRateBp: percentBp(fd, 'gstPercent') ?? Number.NaN,
  };
}

/** Tags from the TermPicker; undefined when the form had no picker (leave tags alone). */
function termIdsOf(fd: FormData): string[] | undefined {
  return fd.has('termsShown') ? list(fd, 'termIds') : undefined;
}

export async function saveProduct(_: FormState, fd: FormData): Promise<FormState> {
  let createdId: string | null = null;
  const state = await runAdmin(async (ctx) => {
    const id = str(fd, 'id');
    const row = await upsertProduct(ctx, {
      id,
      ...productFields(fd),
      slug: await slugFor(ctx, 'product', fd, id),
      // The brand comes from the list (D-177); its name is copied onto the product.
      brandId: fd.has('brandId') ? (str(fd, 'brandId') ?? null) : undefined,
      author: nullable(fd, 'author'),
      isbn: str(fd, 'isbn') ?? null,
      edition: nullable(fd, 'edition'),
      // Board / subject / language text is derived from the tags (D-123).
      termIds: termIdsOf(fd),
      openBoxDefault: bool(fd, 'openBoxDefault'),
      privateLabel: bool(fd, 'privateLabel'),
      checkoutAddon: bool(fd, 'checkoutAddon'),
      kitOnly: bool(fd, 'kitOnly'),
      personalised: bool(fd, 'personalised'),
      grades: list(fd, 'grades').map(Number),
      schoolIds: list(fd, 'schoolIds'),
    });
    catalogListsChanged();
    if (!id) createdId = row.id;
  });
  if (createdId) redirect(`/admin/products/${createdId}` as Route);
  return state;
}

export async function archiveProductAction(productId: string, _: FormState): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await archiveProduct(ctx, productId);
    catalogListsChanged();
    return 'Archived';
  });
}

const bulkMessage = (r: BulkDeleteResult) =>
  [
    format(t.admin.bulkDelete.deleted, { n: r.deleted }),
    r.archived ? format(t.admin.bulkDelete.archived, { n: r.archived }) : '',
    r.closed ? format(t.admin.bulkDelete.closed, { n: r.closed }) : '',
  ]
    .filter(Boolean)
    .join(' ');

/** Delete the ticked products or kits (super admins, D-195). */
export async function bulkDeleteProductsAction(
  kind: 'standard' | 'kit',
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      const r = await bulkDeleteProducts(ctx, kind, fd.getAll('ids').map(String));
      catalogListsChanged();
      return bulkMessage(r);
    },
    [kind === 'kit' ? '/admin/kits' : '/admin/products'],
  );
}

/** Delete the ticked booklists (super admins, D-195). */
export async function bulkDeleteBooklistsAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(
    async (ctx) => bulkMessage(await bulkDeleteBooklists(ctx, fd.getAll('ids').map(String))),
    ['/admin/booklists'],
  );
}

function parseOptions(text: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of (text ?? '').split(/[;\n]/)) {
    const [k, ...v] = pair.split('=');
    if (k?.trim() && v.length) out[k.trim()] = v.join('=').trim();
  }
  return out;
}

export async function saveSku(productId: string, _: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await upsertSku(ctx, {
      id: str(fd, 'id'),
      productId,
      skuCode: str(fd, 'skuCode') ?? '',
      title: str(fd, 'title') ?? '',
      options: parseOptions(str(fd, 'options')),
      mrpPaise: paise(fd, 'mrp') ?? Number.NaN,
      pricePaise: paise(fd, 'price') ?? Number.NaN,
      weightG: int(fd, 'weightG') ?? 0,
      barcode: nullable(fd, 'barcode'),
      backorderDays: int(fd, 'backorderDays') || null,
      sort: int(fd, 'sort') ?? 0,
      active: bool(fd, 'active'),
    });
  });
}

export async function toggleSku(skuId: string, active: boolean, _: FormState): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await setSkuActive(ctx, skuId, active);
    return active ? 'Activated' : 'Deactivated';
  });
}

export async function uploadImage(
  productId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  return runAdmin(async (ctx) => {
    const file = fd.get('file');
    if (!(file instanceof File) || file.size === 0) throw invalid('choose an image file');
    await addProductImage(ctx, storage(), {
      productId,
      skuId: nullable(fd, 'skuId'),
      bytes: new Uint8Array(await file.arrayBuffer()),
      alt: str(fd, 'alt'),
    });
    return 'Uploaded';
  });
}

export async function deleteImage(imageId: string, _: FormState): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await removeProductImage(ctx, storage(), imageId);
    return 'Removed';
  });
}

// ---------------------------------------------------------------- kits

/** Components are entered one per line: `SKU-CODE, qty[, optional]`. */
function parseComponentLines(
  text: string,
): { code: string; quantity: number; optional: boolean; line: number }[] {
  return text
    .split('\n')
    .map((l, i) => ({ raw: l.trim(), line: i + 1 }))
    .filter((l) => l.raw)
    .map(({ raw, line }) => {
      const [code = '', qty = '1', opt = ''] = raw.split(/[,\t]/).map((x) => x.trim());
      const quantity = Number(qty);
      if (!Number.isInteger(quantity) || quantity < 1)
        throw invalid(`component line ${line}: quantity must be a whole number`);
      return {
        code: code.toUpperCase(),
        quantity,
        optional: /^(optional|opt|yes|y|true)$/i.test(opt),
        line,
      };
    });
}

export async function saveKit(_: FormState, fd: FormData): Promise<FormState> {
  let createdId: string | null = null;
  const state = await runAdmin(async (ctx) => {
    const lines = parseComponentLines(str(fd, 'components') ?? '');
    const ids = await adminSkuIdsByCode(
      ctx,
      lines.map((l) => l.code),
    );
    const missing = lines.filter((l) => !ids.has(l.code));
    if (missing.length)
      throw invalid(`unknown SKU codes: ${missing.map((m) => m.code).join(', ')}`);
    const pricingMode = (str(fd, 'pricingMode') ?? 'fixed') as
      'fixed' | 'components_minus_discount';
    const discountType = str(fd, 'discountType') as 'percent' | 'flat' | undefined;
    const productId = str(fd, 'productId');
    const result = await upsertKit(ctx, {
      productId,
      ...productFields(fd),
      slug: await slugFor(ctx, 'product', fd, productId),
      skuCode: str(fd, 'skuCode') ?? '',
      // Several schools may share a kit (D-185); the first ticked is its main school.
      schoolIds: list(fd, 'schoolIds'),
      schoolId: list(fd, 'schoolIds')[0] ?? nullable(fd, 'schoolId'),
      grade: str(fd, 'grade') !== undefined ? Number(str(fd, 'grade')) : null,
      academicYear: nullable(fd, 'academicYear'),
      stockMode: (str(fd, 'stockMode') ?? 'virtual') as 'virtual' | 'preassembled' | 'packed',
      contents: (str(fd, 'contents') ?? '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      termIds: termIdsOf(fd),
      pricingMode,
      fixedPricePaise: pricingMode === 'fixed' ? (paise(fd, 'fixedPrice') ?? null) : null,
      mrpPaise: paise(fd, 'mrp') ?? null,
      discount:
        pricingMode === 'components_minus_discount' && discountType
          ? {
              type: discountType,
              value:
                discountType === 'percent'
                  ? (percentBp(fd, 'discountValue') ?? 0)
                  : (paise(fd, 'discountValue') ?? 0),
            }
          : null,
      components: lines.map((l) => ({
        skuId: ids.get(l.code)!,
        quantity: l.quantity,
        optional: l.optional,
      })),
    });
    catalogListsChanged();
    if (!productId) createdId = result.productId;
    return `Saved — kit price ${(result.pricePaise / 100).toFixed(2)}`;
  });
  if (createdId) redirect(`/admin/kits/${createdId}` as Route);
  return state;
}

// ---------------------------------------------------------------- schools

export async function saveSchool(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await upsertSchool(ctx, {
      id: str(fd, 'id'),
      name: str(fd, 'name') ?? '',
      slug: await slugFor(ctx, 'school', fd, str(fd, 'id')),
      city: str(fd, 'city') ?? '',
      board: nullable(fd, 'board'),
      locationId: nullable(fd, 'locationId'),
      requiresVerification: bool(fd, 'requiresVerification'),
      active: bool(fd, 'active'),
      partnerShareBp: percentBp(fd, 'partnerSharePct') ?? 0,
    });
  });
}

// ---------------------------------------------------------------- locations

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

/** Pickup hours, one field per day: `09:00-13:00, 14:00-18:00` (empty = closed). */
function parseHours(fd: FormData): PickupHours {
  const out: PickupHours = {};
  for (const d of DAYS) {
    const v = str(fd, `hours_${d}`);
    if (!v) continue;
    out[d] = v.split(',').map((r) => {
      const m = r.trim().match(/^(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})$/);
      if (!m) throw invalid(`${d}: use HH:MM-HH:MM`);
      return [m[1]!, m[2]!];
    });
  }
  return out;
}

export async function createLocationAction(_: FormState, fd: FormData): Promise<FormState> {
  let id: string | null = null;
  const state = await runAdmin(async (ctx) => {
    const row = await createLocation(ctx, {
      type: (str(fd, 'type') ?? 'school_store') as 'school_store',
      code: str(fd, 'code'),
      name: str(fd, 'name') ?? '',
      addressLine: str(fd, 'addressLine') ?? '',
      city: str(fd, 'city') ?? '',
      state: str(fd, 'state') ?? '',
      pincode: str(fd, 'pincode') ?? '',
      phone: nullable(fd, 'phone'),
      pickupEnabled: bool(fd, 'pickupEnabled'),
    });
    id = row.id;
  });
  if (id) redirect(`/admin/locations/${id}?created=1` as Route);
  return state;
}

export async function saveLocation(
  locationId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  return runAdmin(async (ctx) => {
    const num = (k: string) => (str(fd, k) !== undefined ? Number(str(fd, k)) : null);
    await updateLocation(ctx, locationId, {
      name: str(fd, 'name'),
      addressLine: str(fd, 'addressLine'),
      phone: nullable(fd, 'phone'),
      gstin: nullable(fd, 'gstin'),
      legalName: nullable(fd, 'legalName'),
      lat: num('lat'),
      lng: num('lng'),
      active: bool(fd, 'active'),
      pickupEnabled: bool(fd, 'pickupEnabled'),
      pickupHours: parseHours(fd),
      localDeliveryEnabled: bool(fd, 'localDeliveryEnabled'),
      packSlaHours: int(fd, 'packSlaHours'),
      courierPickupRef: nullable(fd, 'courierPickupRef'),
    });
  });
}

export async function addServiceArea(
  locationId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  return runAdmin(async (ctx) => {
    const kind = str(fd, 'targetKind');
    const value = str(fd, 'targetValue') ?? '';
    const target =
      kind === 'pincode'
        ? { kind: 'pincode' as const, pincode: value }
        : kind === 'city'
          ? { kind: 'city' as const, city: value }
          : kind === 'state'
            ? { kind: 'state' as const, state: value }
            : { kind: 'all_india' as const };
    await upsertServiceArea(ctx, {
      locationId,
      mode: (str(fd, 'mode') ?? 'courier') as 'courier',
      target,
      etaMinDays: int(fd, 'etaMinDays') ?? 0,
      etaMaxDays: int(fd, 'etaMaxDays') ?? 0,
    });
    return 'Service area added';
  });
}

export async function removeServiceArea(id: string, _: FormState): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await deleteServiceArea(ctx, id);
    return 'Removed';
  });
}

export async function clearRadiusAction(locationId: string, _: FormState): Promise<FormState> {
  return runAdmin(async (ctx) => {
    const n = await clearRadius(ctx, locationId);
    return format(t.admin.radiusCleared, { n });
  });
}

export async function generateRadius(
  locationId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  return runAdmin(async (ctx) => {
    const r = await materialiseRadius(ctx, {
      locationId,
      radiusKm: Number(str(fd, 'radiusKm')),
      etaMinDays: int(fd, 'etaMinDays') ?? 1,
      etaMaxDays: int(fd, 'etaMaxDays') ?? 1,
    });
    return `${r.pincodes.length} pincodes within the radius`;
  });
}

// ---------------------------------------------------------------- CSV import

export async function importCsv(_: FormState, fd: FormData): Promise<FormState> {
  const kind = csvKinds.safeParse(str(fd, 'kind'));
  return runAdmin(async (ctx) => {
    if (!kind.success) throw invalid('choose what to import');
    const file = fd.get('file');
    if (!(file instanceof File) || file.size === 0) throw invalid('choose a CSV file');
    const dryRun = bool(fd, 'dryRun');
    const r = await CSV_IMPORTERS[kind.data as CsvKind](ctx, await file.text(), { dryRun });
    if (r.errors.length) {
      const lines = r.errors
        .slice(0, 50)
        .map((e) => `line ${e.row}${e.field ? ` (${e.field})` : ''}: ${e.message}`);
      throw Object.assign(
        invalid(`${format(t.admin.rowErrors, { n: r.errors.length })}\n${lines.join('\n')}`),
        {},
      );
    }
    return format(dryRun ? t.admin.dryRunOk : t.admin.importOk, {
      created: r.created,
      updated: r.updated,
      unchanged: r.unchanged,
    });
  });
}

// ---------------------------------------------------------------- product links (D-109)

export async function addRelationAction(
  productId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      await addProductRelation(ctx, {
        productId,
        relatedProductId: str(fd, 'relatedProductId') ?? '',
        kind: str(fd, 'kind') === 'cross_sell' ? 'cross_sell' : 'related',
        twoWay: bool(fd, 'twoWay'),
      });
      return t.admin.relations.added;
    },
    ['/admin/products'],
  );
}

export async function removeRelationAction(
  productId: string,
  relatedProductId: string,
  kind: 'cross_sell' | 'related',
  _: FormState,
): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      await removeProductRelation(ctx, { productId, relatedProductId, kind });
      return t.admin.relations.removed;
    },
    ['/admin/products'],
  );
}

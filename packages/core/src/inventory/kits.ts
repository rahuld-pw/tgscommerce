import { schema, sql } from '@gk/db';
import { type KitAssemblyInput, kitAssemblySchema } from '@gk/validators';
import { invalid, notFound } from '../errors';
import type { AdminContext } from '../admin/tx';
import { assertAtLocation, inventoryTx, type Move } from './ledger';
import { assertLocation } from './stock';

/**
 * Build (quantity > 0) or break up (quantity < 0) pre-assembled kits at a location. Every
 * component, optional ones included, goes into a built kit. Store staff or above.
 */
export async function assembleKits(ctx: AdminContext, raw: KitAssemblyInput) {
  const input = kitAssemblySchema.parse(raw);
  assertAtLocation(ctx.actor, input.locationId, 'staff');
  return inventoryTx(ctx, async ({ tx, actorId, move, audit }) => {
    await assertLocation(tx, input.locationId);
    const [kit] = await tx
      .select({ stockMode: schema.kits.stockMode, code: schema.skus.skuCode })
      .from(schema.kits)
      .innerJoin(schema.skus, sql`${schema.skus.id} = ${schema.kits.skuId}`)
      .where(sql`${schema.kits.skuId} = ${input.kitSkuId}`);
    if (!kit) throw notFound('kit');
    if (kit.stockMode !== 'preassembled') {
      throw invalid(
        'only pre-assembled kits are built in advance; virtual kits use component stock',
      );
    }
    const components = await tx
      .select({ skuId: schema.kitComponents.componentSkuId, qty: schema.kitComponents.quantity })
      .from(schema.kitComponents)
      .where(sql`${schema.kitComponents.kitSkuId} = ${input.kitSkuId}`);
    if (!components.length) throw invalid('this kit has no components');

    const n = input.quantity;
    const build = n > 0;
    const [assembly] = await tx
      .insert(schema.kitAssemblies)
      .values({ kitSkuId: input.kitSkuId, locationId: input.locationId, quantity: n, actorId })
      .returning();
    const type = build ? ('kit_assemble' as const) : ('kit_disassemble' as const);
    const moves: Move[] = [
      ...components.map((c): Move => ({
        skuId: c.skuId,
        locationId: input.locationId,
        type,
        onHand: -c.qty * n,
        refType: 'kit_assembly',
        refId: assembly!.id,
      })),
      {
        skuId: input.kitSkuId,
        locationId: input.locationId,
        type,
        onHand: n,
        refType: 'kit_assembly',
        refId: assembly!.id,
      },
    ];
    const after = await move(moves);
    await audit({
      action: build ? 'kit.assemble' : 'kit.disassemble',
      entityType: 'kit_assembly',
      entityId: assembly!.id,
      after: { kit: kit.code, locationId: input.locationId, quantity: n },
    });
    return { assemblyId: assembly!.id, kitOnHand: after[after.length - 1]!.onHand };
  });
}

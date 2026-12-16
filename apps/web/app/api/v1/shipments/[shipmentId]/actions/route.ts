import {
  assignAgent,
  dispatchDelivery,
  markHandedToCourier,
  markPacked,
  shipmentDetail,
  startPacking,
} from '@gk/core';
import { shipmentActionSchema } from '@gk/validators';
import { parseJson } from '@/server/api';
import { badId, fxRoute, notFoundResponse } from '@/server/api-fx';

export const dynamic = 'force-dynamic';

/**
 * Store-mode shipment moves: start packing, packed (ready for pickup / ready to ship), assign an
 * agent, out for delivery (store or the agent), handed to courier. `version` is the optimistic lock from the detail response.
 */
export async function POST(
  req: Request,
  rc: RouteContext<'/api/v1/shipments/[shipmentId]/actions'>,
) {
  const { shipmentId } = await rc.params;
  if (badId(shipmentId)) return notFoundResponse();
  const body = await parseJson(req, shipmentActionSchema);
  if (body instanceof Response) return body;
  return fxRoute(async ({ deps, actor, user }) => {
    const input = { shipmentId, expectVersion: body.version ?? null };
    if (body.action === 'start_packing') await startPacking(deps, actor, input);
    else if (body.action === 'mark_packed') await markPacked(deps, actor, input);
    else if (body.action === 'assign_agent')
      await assignAgent(deps, actor, {
        shipmentId,
        agentId: body.agentId ?? null,
      });
    else if (body.action === 'dispatch') await dispatchDelivery(deps, actor, input);
    else await markHandedToCourier(deps, actor, input);
    return {
      shipment: await shipmentDetail(
        deps.db,
        { userId: user.userId, roles: user.roles },
        shipmentId,
      ),
    };
  });
}

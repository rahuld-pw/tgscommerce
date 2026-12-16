import { resendDeliveryOtp, shipmentDetail } from '@gk/core';
import { badId, fxRoute, notFoundResponse } from '@/server/api-fx';

export const dynamic = 'force-dynamic';

/** Send the delivery OTP to the customer again (same code; 60 s apart, at most 5 sends). */
export async function POST(
  _req: Request,
  rc: RouteContext<'/api/v1/shipments/[shipmentId]/resend-otp'>,
) {
  const { shipmentId } = await rc.params;
  if (badId(shipmentId)) return notFoundResponse();
  return fxRoute(async ({ deps, actor, user }) => {
    await resendDeliveryOtp(deps, actor, shipmentId);
    return {
      shipment: await shipmentDetail(
        deps.db,
        { userId: user.userId, roles: user.roles },
        shipmentId,
      ),
    };
  });
}

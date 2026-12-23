import { createPaymentLink } from '@gk/core';
import { paymentLinkRequestSchema } from '@gk/validators';
import { parseJson } from '@/server/api';
import { badId, fxRoute, notFoundResponse } from '@/server/api-fx';
import { absoluteUrl } from '@/server/seo';

export const dynamic = 'force-dynamic';

/** Payment link for what a pay-at-store pickup owes (D-156); the server works out the amount. */
export async function POST(
  req: Request,
  rc: RouteContext<'/api/v1/shipments/[shipmentId]/payment-link'>,
) {
  const { shipmentId } = await rc.params;
  if (badId(shipmentId)) return notFoundResponse();
  const body = await parseJson(req, paymentLinkRequestSchema);
  if (body instanceof Response) return body;
  return fxRoute(async ({ deps, actor }) => {
    const link = await createPaymentLink(deps, actor, { shipmentId, send: !!body.send });
    return {
      url: absoluteUrl(link.path),
      amountPaise: link.amountPaise,
      expiresAt: link.expiresAt,
    };
  });
}

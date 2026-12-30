import { z } from 'zod';
import * as v from './index';

/**
 * OpenAPI 3.0 document for /api/v1, generated from the shared Zod schemas. Served at
 * /api/v1/openapi.json and written to packages/api-client by `pnpm --filter @gk/api-client generate`.
 */

const REF = (id: string) => `#/components/schemas/${id}`;
const MAX_INT = 9007199254740991;

/** Drop Zod's safe-integer bounds and $id noise; point local definitions at components. */
function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(node)) {
    if (k === '$id' || k === 'definitions' || k === '$schema') continue;
    if ((k === 'minimum' && val === -MAX_INT) || (k === 'maximum' && val === MAX_INT)) continue;
    if (k === '$ref' && typeof val === 'string')
      out[k] = val.replace('#/definitions/', '#/components/schemas/');
    else out[k] = clean(val);
  }
  return out;
}

function schemaOf(s: z.ZodType, io: 'input' | 'output' = 'output') {
  const id = z.globalRegistry.get(s)?.id;
  if (id) return { $ref: REF(id) };
  return clean(
    z.toJSONSchema(s, {
      target: 'openapi-3.0',
      metadata: z.globalRegistry,
      io,
      unrepresentable: 'any',
    }),
  );
}

type Op = {
  summary: string;
  tags: string[];
  auth?: boolean;
  query?: z.ZodObject;
  path?: string[];
  body?: z.ZodType;
  /** multipart/form-data body: text fields from a Zod object, plus file fields (name → description). */
  form?: { fields: z.ZodObject; files?: Record<string, string> };
  response?: z.ZodType;
  status?: number;
};

function formSchema(form: NonNullable<Op['form']>) {
  const base = schemaOf(form.fields, 'input') as {
    properties?: Record<string, unknown>;
    required?: string[];
  };
  const files = Object.fromEntries(
    Object.entries(form.files ?? {}).map(([name, description]) => [
      name,
      { type: 'array', items: { type: 'string', format: 'binary' }, description },
    ]),
  );
  return { ...base, type: 'object', properties: { ...base.properties, ...files } };
}

function operation(op: Op) {
  const parameters: unknown[] = [];
  for (const name of op.path ?? [])
    parameters.push({ name, in: 'path', required: true, schema: { type: 'string' } });
  if (op.query) {
    const props = (schemaOf(op.query, 'input') as {
      properties: Record<string, unknown>;
      required?: string[];
    }) ?? { properties: {} };
    for (const [name, schema] of Object.entries(props.properties)) {
      parameters.push({
        name,
        in: 'query',
        required: props.required?.includes(name) ?? false,
        schema,
      });
    }
  }
  const status = String(op.status ?? 200);
  return {
    summary: op.summary,
    tags: op.tags,
    ...(op.auth ? { security: [{ bearer: [] }, { cookie: [] }] } : {}),
    ...(parameters.length ? { parameters } : {}),
    ...(op.body
      ? {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: schemaOf(op.body, 'input') } },
          },
        }
      : {}),
    ...(op.form
      ? {
          requestBody: {
            required: true,
            content: { 'multipart/form-data': { schema: formSchema(op.form) } },
          },
        }
      : {}),
    responses: {
      [status]: op.response
        ? { description: 'OK', content: { 'application/json': { schema: schemaOf(op.response) } } }
        : { description: 'No content' },
      default: {
        description: 'Error',
        content: { 'application/json': { schema: { $ref: REF('Error') } } },
      },
    },
  };
}

const sessionResponse = z.object({
  token: z.string(),
  expiresAt: z.string(),
  user: z.record(z.string(), z.unknown()),
});
const pincodeQuery = z.object({ pincode: v.pincodeSchema.optional() });

const paths: Record<string, Record<string, Op>> = {
  '/auth/otp/request': {
    post: {
      summary: 'Send a login OTP by SMS',
      tags: ['auth'],
      body: v.requestOtpInput,
      response: z.object({ phone: z.string() }),
    },
  },
  '/auth/otp/verify': {
    post: {
      summary: 'Verify OTP; returns a bearer token',
      tags: ['auth'],
      body: v.verifyOtpInput,
      response: sessionResponse,
    },
  },
  '/auth/methods': {
    get: {
      summary: 'Which customer login methods this server offers',
      tags: ['auth'],
      response: v.loginMethodsResponse,
    },
  },
  '/auth/email-otp/request': {
    post: {
      summary: 'Send a login code by email',
      tags: ['auth'],
      body: v.requestEmailOtpInput,
      response: z.object({ email: z.string() }),
    },
  },
  '/auth/email-otp/verify': {
    post: {
      summary: 'Verify an emailed code; returns a bearer token',
      tags: ['auth'],
      body: v.verifyEmailOtpInput,
      response: sessionResponse,
    },
  },
  '/auth/signup': {
    post: {
      summary:
        'Customer sign-up: verify the code from /auth/email-otp/request, save the name and first student; returns a bearer token',
      tags: ['auth'],
      body: v.signupVerifyInput,
      response: sessionResponse,
    },
  },
  '/auth/password': {
    post: {
      summary: 'Staff email + password login',
      tags: ['auth'],
      body: v.passwordLoginInput,
      response: sessionResponse,
    },
  },
  '/auth/logout': {
    post: { summary: 'Revoke the current session', tags: ['auth'], auth: true, status: 204 },
  },
  '/me': {
    get: {
      summary: 'Current user',
      tags: ['auth'],
      auth: true,
      response: z.object({ user: z.record(z.string(), z.unknown()) }),
    },
  },
  '/categories': {
    get: {
      summary: 'Category tree',
      tags: ['catalog'],
      response: z.object({ categories: z.array(v.categoryNodeSchema) }),
    },
  },
  '/catalog/filters': {
    get: {
      summary: 'Board, stream, subject, medium, publisher and section filter values',
      tags: ['catalog'],
      response: v.catalogFiltersResponseSchema,
    },
  },
  '/products': {
    get: {
      summary: 'List / search products (filtered to the pincode when known)',
      tags: ['catalog'],
      query: v.productListQuerySchema,
      response: v.productListResponseSchema,
    },
  },
  '/search/suggest': {
    get: {
      summary:
        'Instant search: matching products, categories, schools and popular searches (D-187)',
      tags: ['catalog'],
      query: v.searchSuggestQuerySchema,
      response: v.searchSuggestionsSchema,
    },
  },
  '/products/{slug}': {
    get: {
      summary: 'Product detail with fulfilment options',
      tags: ['catalog'],
      path: ['slug'],
      query: pincodeQuery,
      response: v.productResponseSchema,
    },
  },
  '/products/{slug}/recommendations': {
    get: {
      summary: 'Frequently bought together, related and similar products',
      tags: ['catalog'],
      path: ['slug'],
      query: pincodeQuery,
      response: v.productRecommendationsResponseSchema,
    },
  },
  '/products/{slug}/size-guide': {
    get: {
      summary: 'Sizes suggested from your past orders (one size up after about 9 months)',
      tags: ['catalog'],
      auth: true,
      path: ['slug'],
      response: z.object({ suggestions: z.array(v.sizeSuggestionSchema) }),
    },
  },
  '/kits/{slug}': {
    get: {
      summary: 'Kit detail with components',
      tags: ['catalog'],
      path: ['slug'],
      query: pincodeQuery,
      response: v.kitResponseSchema,
    },
  },
  '/kits/{slug}/quote': {
    post: {
      summary: 'Price a kit with optional components removed',
      tags: ['catalog'],
      path: ['slug'],
      body: v.kitQuoteRequestSchema,
      response: v.kitQuoteResponseSchema,
    },
  },
  '/schools': {
    get: {
      summary: 'Schools',
      tags: ['catalog'],
      response: z.object({ schools: z.array(v.schoolSummarySchema) }),
    },
  },
  '/schools/{slug}': {
    get: {
      summary: 'Shop by school and class',
      tags: ['catalog'],
      path: ['slug'],
      query: z.object({
        grade: v.gradeSchema.optional(),
        pincode: v.pincodeSchema.optional(),
      }),
      response: v.schoolPageResponseSchema,
    },
  },
  '/availability': {
    post: {
      summary: 'Pickup and delivery options for items at a pincode',
      tags: ['catalog'],
      body: v.availabilityRequestSchema,
      response: v.availabilityResultSchema,
    },
  },
  '/pincodes/{pincode}': {
    get: {
      summary: 'Look up a pincode',
      tags: ['location'],
      path: ['pincode'],
      response: z.object({ pincode: v.resolvedLocationSchema }),
    },
  },
  '/location/resolve': {
    post: {
      summary: 'Resolve location from coordinates or pincode (sets web cookie)',
      tags: ['location'],
      body: v.locationResolveSchema,
      response: z.object({ location: v.resolvedLocationSchema }),
    },
  },
  '/catalog/classes': {
    get: {
      summary: 'Class levels named by admins, in order; hidden ones have active false (D-186)',
      tags: ['catalog'],
      response: v.classLevelsResponseSchema,
    },
  },
  '/site/brand': {
    get: {
      summary: 'Shop name and logo set by admins (D-122)',
      tags: ['site'],
      response: v.siteBrandResponseSchema,
    },
  },
  '/location/pickup-stores': {
    get: {
      summary: 'School stores a shopper at this pincode can collect from (D-118)',
      tags: ['location'],
      query: z.object({ pincode: v.pincodeSchema }),
      response: v.pickupStoresResponseSchema,
    },
  },
  '/pricing/quote': {
    post: {
      summary:
        'Server-side price of cart lines at this moment, with offers, an optional coupon and the GST breakup (coupon checks are rate limited)',
      tags: ['pricing'],
      body: v.quoteRequestSchema,
      response: v.cartQuoteResponseSchema,
    },
  },
  '/cart': {
    get: {
      summary:
        'The cart re-priced and re-checked now (per-line problems, shipments, quote). Guests send X-Cart-Token',
      tags: ['cart'],
      query: pincodeQuery,
      response: v.cartResponseSchema,
    },
    patch: {
      summary: 'Set pincode, ship-together or coupon code (coupon checks are rate limited)',
      tags: ['cart'],
      body: v.cartOptionsSchema,
      response: v.cartResponseSchema,
    },
  },
  '/cart/items': {
    post: {
      summary: 'Add a line (identical lines add up, max 99); returns the cart',
      tags: ['cart'],
      body: v.cartAddInputSchema,
      response: v.cartResponseSchema,
    },
  },
  '/cart/fulfilment': {
    post: {
      summary:
        'Move the whole cart to store pickup or home delivery where possible (pickup first, D-125)',
      tags: ['cart'],
      body: v.cartFulfilmentInputSchema,
      response: v.cartResponseSchema,
    },
  },
  '/cart/quantities': {
    get: {
      summary: 'Units in the cart per SKU (for product card steppers)',
      tags: ['cart'],
      response: v.cartQuantitiesResponseSchema,
    },
  },
  '/cart/quick': {
    post: {
      summary: 'One unit more or fewer of a SKU; the server picks delivery or pickup',
      tags: ['cart'],
      body: v.cartQuickInputSchema,
      response: v.cartQuantitiesResponseSchema,
    },
  },
  '/cart/items/{itemId}': {
    patch: {
      summary: 'Change quantity, fulfilment, pickup store or open-box',
      tags: ['cart'],
      path: ['itemId'],
      body: v.cartItemPatchSchema,
      response: v.cartResponseSchema,
    },
    delete: {
      summary: 'Remove a line',
      tags: ['cart'],
      path: ['itemId'],
      response: v.cartResponseSchema,
    },
  },
  '/addresses': {
    get: {
      summary: 'Saved addresses',
      tags: ['account'],
      auth: true,
      response: v.addressListResponseSchema,
    },
    post: {
      summary: 'Add an address',
      tags: ['account'],
      auth: true,
      body: v.addressInputSchema,
      response: v.addressSchema,
      status: 201,
    },
  },
  '/addresses/{id}': {
    put: {
      summary: 'Change a saved address (isDefault: true makes it the default)',
      tags: ['account'],
      auth: true,
      path: ['id'],
      body: v.addressInputSchema,
      response: v.addressSchema,
    },
    delete: {
      summary: 'Remove a saved address (past orders keep their copy)',
      tags: ['account'],
      auth: true,
      path: ['id'],
      status: 204,
    },
  },
  '/checkout/payment-options': {
    get: {
      summary: 'Payment modes the shop offers: cash on delivery and pay at the store (D-134)',
      tags: ['checkout'],
      response: v.paymentOptionsSchema,
    },
  },
  '/checkout': {
    post: {
      summary:
        'Start checkout: prices, allocates and reserves the cart, then opens a payment order (or places a COD order). Idempotent per idempotencyKey',
      tags: ['checkout'],
      auth: true,
      body: v.checkoutStartSchema,
      response: v.checkoutStateSchema,
      status: 201,
    },
  },
  '/checkout/credit': {
    post: {
      summary:
        'Balance of a gift card or credit note the signed-in user may spend (D-158). Rate-limited',
      tags: ['checkout'],
      auth: true,
      body: v.creditCheckInputSchema,
      response: v.creditCheckSchema,
    },
  },
  '/checkout/{sessionId}': {
    get: {
      summary: 'Checkout state',
      tags: ['checkout'],
      auth: true,
      path: ['sessionId'],
      response: v.checkoutStateSchema,
    },
  },
  '/checkout/{sessionId}/verify': {
    post: {
      summary: 'Verify the payment gateway callback signature; places the order exactly once',
      tags: ['checkout'],
      auth: true,
      path: ['sessionId'],
      body: v.checkoutVerifySchema,
      response: v.paymentResultSchema,
    },
  },
  '/checkout/{sessionId}/cancel': {
    post: {
      summary: 'Abandon a checkout and release the held stock',
      tags: ['checkout'],
      auth: true,
      path: ['sessionId'],
      status: 204,
    },
  },
  '/orders': {
    get: {
      summary: 'My orders, newest first',
      tags: ['orders'],
      auth: true,
      response: v.orderListResponseSchema,
    },
  },
  '/orders/{orderNo}': {
    get: {
      summary: 'One of my orders, with shipments and pickup codes',
      tags: ['orders'],
      auth: true,
      path: ['orderNo'],
      response: v.orderDetailResponseSchema,
    },
  },
  '/orders/{orderNo}/cancel': {
    post: {
      summary: 'Cancel what can still be cancelled (before packing); refunds start at once',
      tags: ['orders'],
      auth: true,
      path: ['orderNo'],
      body: v.orderCancelRequestSchema,
      response: v.orderDetailResponseSchema,
    },
  },
  '/orders/{orderNo}/returns': {
    post: {
      summary: 'Request a return for delivered items (within the return window)',
      tags: ['orders'],
      auth: true,
      path: ['orderNo'],
      body: v.returnRequestSchema,
      response: v.returnRequestResponseSchema,
    },
  },
  '/orders/{orderNo}/shipments/{shipmentId}/invoice': {
    get: {
      summary: 'GST tax invoice for one shipment (application/pdf)',
      tags: ['orders'],
      auth: true,
      path: ['orderNo', 'shipmentId'],
    },
  },
  '/staff/locations': {
    get: {
      summary: 'Locations the signed-in staff member works at (store/agent mode)',
      tags: ['staff'],
      auth: true,
      response: z.object({ locations: z.array(v.staffLocationSchema) }),
    },
  },
  '/staff/locations/{locationId}/shipments': {
    get: {
      summary: 'Fulfilment queue at a location (status: open | all | a shipment status)',
      tags: ['staff'],
      auth: true,
      path: ['locationId'],
      query: v.staffQueueQuerySchema,
      response: z.object({ shipments: z.array(v.fulfilmentRowSchema) }),
    },
  },
  '/staff/locations/{locationId}/stock': {
    get: {
      summary: 'Stock lookup at a location (50 per page)',
      tags: ['staff'],
      auth: true,
      path: ['locationId'],
      query: v.stockQuerySchema,
      response: z.object({
        rows: z.array(v.stockRowSchema),
        total: z.number().int(),
        page: z.number().int(),
        pageSize: z.number().int(),
      }),
    },
  },
  '/staff/locations/{locationId}/pickup/verify': {
    post: {
      summary:
        'Check a pickup code (keypad, or a scanned GKPICKUP QR); a wrong code is 200 with ok=false',
      tags: ['staff'],
      auth: true,
      path: ['locationId'],
      body: v.pickupVerifyRequestSchema,
      response: v.codeCheckSchema,
    },
  },
  '/staff/locations/{locationId}/counts': {
    get: {
      summary: 'Cycle counts at a location',
      tags: ['staff'],
      auth: true,
      path: ['locationId'],
      response: z.object({ counts: z.array(v.countRowSchema) }),
    },
    post: {
      summary: 'Start a cycle count (whole location or one category)',
      tags: ['staff'],
      auth: true,
      path: ['locationId'],
      body: v.countStartRequestSchema,
      response: z.object({ countId: z.string() }),
    },
  },
  '/staff/counts/{countId}': {
    get: {
      summary: 'One cycle count with its lines',
      tags: ['staff'],
      auth: true,
      path: ['countId'],
      response: v.countDetailSchema,
    },
  },
  '/staff/counts/{countId}/lines': {
    put: {
      summary: 'Save counted quantities (draft counts only)',
      tags: ['staff'],
      auth: true,
      path: ['countId'],
      body: v.countLinesRequestSchema,
      response: v.countDetailSchema,
    },
  },
  '/staff/counts/{countId}/submit': {
    post: {
      summary: 'Submit a count for a manager to approve',
      tags: ['staff'],
      auth: true,
      path: ['countId'],
      response: v.countDetailSchema,
    },
  },
  '/agent/drops': {
    get: {
      summary: "The signed-in agent's drops (open plus today's finished)",
      tags: ['agent'],
      auth: true,
      response: z.object({ drops: z.array(v.agentDropSchema) }),
    },
  },
  '/shipments/{shipmentId}': {
    get: {
      summary: 'One shipment for staff or its agent: items, events, what can be done next',
      tags: ['staff'],
      auth: true,
      path: ['shipmentId'],
      response: z.object({ shipment: v.shipmentDetailSchema }),
    },
  },
  '/shipments/{shipmentId}/actions': {
    post: {
      summary: 'Move a shipment: start packing, packed, dispatch to an agent, handed to courier',
      tags: ['staff'],
      auth: true,
      path: ['shipmentId'],
      body: v.shipmentActionSchema,
      response: z.object({ shipment: v.shipmentDetailSchema }),
    },
  },
  '/shipments/{shipmentId}/handover': {
    post: {
      summary: 'Hand over a pickup after the code is re-checked; a wrong code is 200 with ok=false',
      tags: ['staff'],
      auth: true,
      path: ['shipmentId'],
      body: v.handoverRequestSchema,
      response: v.codeCheckSchema,
    },
  },
  '/shipments/{shipmentId}/payment-link': {
    post: {
      summary:
        'Payment link for a pay-at-store pickup (staff, admin or the customer); send=true also messages the customer',
      tags: ['staff'],
      auth: true,
      path: ['shipmentId'],
      body: v.paymentLinkRequestSchema,
      response: v.paymentLinkSchema,
    },
  },
  '/shipments/{shipmentId}/open-box': {
    post: {
      summary: 'Open-box checklist at the door (agent); each rejected item needs a photo',
      tags: ['agent'],
      auth: true,
      path: ['shipmentId'],
      form: {
        fields: z.object({ results: z.string().describe('JSON: [{shipmentItemId, ok, reason?}]') }),
        files: { 'photo.{shipmentItemId}': 'One photo per rejected item (field name per item)' },
      },
      response: z.object({ shipment: v.shipmentDetailSchema }),
    },
  },
  '/shipments/{shipmentId}/deliver': {
    post: {
      summary: "Complete a delivery with the customer's OTP; a wrong OTP is 200 with ok=false",
      tags: ['agent'],
      auth: true,
      path: ['shipmentId'],
      form: {
        fields: v.deliverFieldsSchema,
        files: { photos: 'Proof photos (up to 4, 5 MB each)' },
      },
      response: v.deliveryOutcomeSchema,
    },
  },
  '/shipments/{shipmentId}/fail': {
    post: {
      summary: 'Record a failed delivery attempt',
      tags: ['agent'],
      auth: true,
      path: ['shipmentId'],
      form: { fields: v.failFieldsSchema, files: { photos: 'Proof photos (up to 4, 5 MB each)' } },
      response: z.object({ shipment: v.shipmentDetailSchema }),
    },
  },
  '/shipments/{shipmentId}/resend-otp': {
    post: {
      summary: 'Send the delivery OTP to the customer again',
      tags: ['agent'],
      auth: true,
      path: ['shipmentId'],
      response: z.object({ shipment: v.shipmentDetailSchema }),
    },
  },
  '/shipments/{shipmentId}/position': {
    post: {
      // Only the assigned agent of an own-delivery drop that is out; otherwise 409 not_tracking
      // (the client stops sharing). Reports closer than 8 s apart are ignored (saved: false).
      summary: 'Share the delivery person’s position while out for delivery (D-205)',
      tags: ['agent'],
      auth: true,
      path: ['shipmentId'],
      body: v.positionInputSchema,
      response: v.positionResultSchema,
    },
  },
  '/home': {
    get: {
      summary: 'Home-page hero slides and promoted products (same as the web home page)',
      tags: ['catalog'],
      query: v.homeQuerySchema,
      response: v.homeMarketingSchema,
    },
  },
  '/booklists': {
    get: {
      summary: 'Published school booklists (D-128)',
      tags: ['catalog'],
      query: v.booklistListQuerySchema,
      response: z.object({ booklists: z.array(v.booklistSummarySchema) }),
    },
  },
  '/booklists/{id}': {
    get: {
      summary: 'One booklist with prices and, given a pincode, availability per line',
      tags: ['catalog'],
      path: ['id'],
      query: v.booklistDetailQuerySchema,
      response: z.object({ booklist: v.booklistDetailSchema }),
    },
  },
  '/booklists/{id}/share': {
    get: {
      summary: 'WhatsApp link and message for a class list (with your invite code when signed in)',
      tags: ['catalog'],
      path: ['id'],
      response: v.booklistShareSchema,
    },
  },
  '/booklists/{id}/cart': {
    post: {
      summary: 'Add the chosen lines of a booklist to the cart (X-Cart-Token for guests)',
      tags: ['cart'],
      path: ['id'],
      body: v.booklistCartInputSchema,
      response: v.booklistCartResultSchema,
    },
  },
  '/orders/{orderNo}/reorder': {
    post: {
      summary: 'Buy it again: add a past order’s items to the cart at today’s prices',
      tags: ['cart'],
      auth: true,
      path: ['orderNo'],
      body: v.reorderInputSchema,
      response: v.booklistCartResultSchema,
    },
  },
  '/orders/{orderNo}/exchanges': {
    get: {
      summary: 'Uniform sizes I can still exchange on this order, and my exchanges (D-167)',
      tags: ['orders'],
      auth: true,
      path: ['orderNo'],
      response: z.object({ plan: v.exchangePlanSchema }),
    },
    post: {
      summary: 'Ask to exchange an item for another size; it is held at the chosen store',
      tags: ['orders'],
      auth: true,
      path: ['orderNo'],
      body: v.exchangeRequestSchema,
      response: v.exchangeRequestResultSchema,
    },
  },
  '/me/exchanges/{exchangeId}/cancel': {
    post: {
      summary: 'Cancel an open size exchange (the held size is released)',
      tags: ['orders'],
      auth: true,
      path: ['exchangeId'],
      response: z.object({ ok: z.literal(true) }),
    },
  },
  '/orders/{orderNo}/help': {
    get: {
      summary: 'My help requests on this order, with their messages (D-174)',
      tags: ['orders'],
      auth: true,
      path: ['orderNo'],
      response: z.object({ requests: z.array(v.helpThreadSchema) }),
    },
    post: {
      summary: 'Ask the store for help with this order',
      tags: ['orders'],
      auth: true,
      path: ['orderNo'],
      body: v.helpOpenSchema,
      response: z.object({ id: z.string(), requestNo: z.string() }),
    },
  },
  '/me/help/{requestId}/messages': {
    post: {
      summary: 'Write again on a help request (a solved one opens again)',
      tags: ['orders'],
      auth: true,
      path: ['requestId'],
      body: v.helpReplySchema,
      response: z.object({ ok: z.literal(true) }),
    },
  },
  '/me/help/{requestId}/resolve': {
    post: {
      summary: 'Mark my help request as solved',
      tags: ['orders'],
      auth: true,
      path: ['requestId'],
      response: z.object({ ok: z.literal(true) }),
    },
  },
  '/products/{slug}/reviews': {
    get: {
      summary: 'Approved reviews, the rating summary and whether I may review it (D-182)',
      tags: ['catalog'],
      path: ['slug'],
      query: v.reviewsQuerySchema,
      response: v.productReviewsResponseSchema,
    },
    post: {
      summary: 'Write or change my review (buyers who received it); it waits for moderation',
      tags: ['catalog'],
      auth: true,
      path: ['slug'],
      body: v.reviewBodySchema,
      response: z.object({ id: z.string(), status: z.literal('pending') }),
    },
  },
  '/me/reviews/{reviewId}': {
    delete: {
      summary: 'Delete my review',
      tags: ['account'],
      auth: true,
      path: ['reviewId'],
      response: z.object({ ok: z.literal(true) }),
    },
  },
  '/me/wishlist': {
    get: {
      summary: 'My saved items, one list per child (D-181)',
      tags: ['account'],
      auth: true,
      query: z.object({ pincode: z.string().optional() }),
      response: z.object({ groups: z.array(v.wishlistGroupSchema) }),
    },
    post: {
      summary: 'Save a product, for the family or one child',
      tags: ['account'],
      auth: true,
      body: v.wishlistAddSchema,
      response: z.object({ saved: z.literal(true) }),
    },
  },
  '/me/wishlist/{itemId}': {
    delete: {
      summary: 'Remove a saved item',
      tags: ['account'],
      auth: true,
      path: ['itemId'],
      response: z.object({ ok: z.literal(true) }),
    },
  },
  '/me/wishlist/share': {
    post: {
      summary: 'Share link for a list (the family list without childId)',
      tags: ['account'],
      auth: true,
      body: v.wishlistShareInputSchema,
      response: v.wishlistShareSchema,
    },
  },
  '/funnel': {
    post: {
      summary:
        'Shopping funnel beacon: visit, product, cart, checkout or paid (D-192). Always 204.',
      tags: ['catalog'],
      body: v.funnelEventInputSchema,
      status: 204,
    },
  },
  '/season': {
    get: {
      summary: 'Back-to-school countdown banner, or null when there is none (D-191)',
      tags: ['catalog'],
      response: z.object({ season: v.seasonViewSchema.nullable() }),
    },
  },
  '/stores': {
    get: {
      summary: 'Stores shoppers can visit, with hours and whether each is open now (D-188)',
      tags: ['catalog'],
      response: z.object({
        stores: z.array(v.publicStoreSchema.extend({ open: v.openStateSchema })),
      }),
    },
  },
  '/stores/{slug}': {
    get: {
      summary: "One store: hours, today's pickup queue and what is in stock",
      tags: ['catalog'],
      path: ['slug'],
      response: v.storePageSchema,
    },
  },
  '/kit-finder': {
    get: {
      summary: "Kit finder: a school's classes, and with grade its lists and kits (D-187)",
      tags: ['catalog'],
      query: v.finderQuerySchema,
      response: v.kitFinderSchema,
    },
  },
  '/deals/today': {
    get: {
      summary: 'Deal of the day, with when it ends (D-187)',
      tags: ['catalog'],
      query: v.homeQuerySchema,
      response: z.object({ deal: v.dealOfDaySchema.nullable() }),
    },
  },
  '/me/prizes': {
    get: {
      summary: 'Prize coupons I won (D-187)',
      tags: ['account'],
      auth: true,
      response: z.object({ prizes: z.array(v.prizeViewSchema.extend({ used: z.boolean() })) }),
    },
  },
  '/prizes/spin': {
    get: {
      summary: 'Spin-the-wheel status (D-187)',
      tags: ['account'],
      auth: true,
      response: v.spinStatusSchema,
    },
    post: {
      summary: 'Spin once; the server picks the prize',
      tags: ['account'],
      auth: true,
      response: v.spinResultSchema,
    },
  },
  '/orders/{orderNo}/scratch': {
    get: {
      summary: "Scratch card on a customer's first order (D-187)",
      tags: ['orders'],
      auth: true,
      path: ['orderNo'],
      response: v.scratchStatusSchema,
    },
    post: {
      summary: 'Scratch the card; the server picks the prize',
      tags: ['orders'],
      auth: true,
      path: ['orderNo'],
      response: z.object({ prize: v.prizeViewSchema }),
    },
  },
  '/me/stock-alerts': {
    get: {
      summary: 'Items I am waiting for, and recent alerts (D-168)',
      tags: ['account'],
      auth: true,
      response: z.object({ alerts: z.array(v.stockAlertSchema) }),
    },
    post: {
      summary: 'Tell me when this sold-out item is in stock again for my pincode',
      tags: ['account'],
      auth: true,
      body: v.stockAlertInputSchema,
      response: z.object({ id: z.string(), created: z.boolean() }),
    },
  },
  '/me/stock-alerts/{alertId}': {
    delete: {
      summary: 'Stop waiting for an item',
      tags: ['account'],
      auth: true,
      path: ['alertId'],
      response: z.object({ ok: z.literal(true) }),
    },
  },
  '/me/children/lists': {
    get: {
      summary: 'Each child’s booklist for this class and the next one (D-154)',
      tags: ['account'],
      auth: true,
      response: z.object({ lists: z.array(v.childListsSchema) }),
    },
  },
  '/booklists/{id}/preorder': {
    post: {
      summary: 'Pre-order a booklist (no payment, no stock held)',
      tags: ['account'],
      auth: true,
      path: ['id'],
      body: v.preorderInputSchema,
      response: z.object({ preorder: v.preorderSchema }),
      status: 201,
    },
  },
  '/me/preorders': {
    get: {
      summary: 'Pre-orders of the signed-in customer',
      tags: ['account'],
      auth: true,
      response: z.object({ preorders: z.array(v.preorderSchema) }),
    },
  },
  '/me/preorders/{id}': {
    delete: {
      summary: 'Cancel an open pre-order',
      tags: ['account'],
      auth: true,
      path: ['id'],
      status: 204,
    },
  },
  '/me/children': {
    get: {
      summary: 'Children on the family account (D-135)',
      tags: ['account'],
      auth: true,
      response: z.object({ children: z.array(v.childSchema) }),
    },
    post: {
      summary: 'Add a child (at most 8)',
      tags: ['account'],
      auth: true,
      body: v.childInputSchema,
      response: z.object({ child: v.childSchema }),
      status: 201,
    },
  },
  '/me/children/{id}': {
    put: {
      summary: 'Change a child',
      tags: ['account'],
      auth: true,
      path: ['id'],
      body: v.childInputSchema,
      response: z.object({ child: v.childSchema }),
    },
    delete: {
      summary: 'Remove a child',
      tags: ['account'],
      auth: true,
      path: ['id'],
      status: 204,
    },
  },
  '/me/rewards': {
    get: {
      summary: 'Points, coupons from points, history and the invite link (D-131)',
      tags: ['account'],
      auth: true,
      response: z.object({ rewards: v.loyaltySummarySchema }),
    },
  },
  '/me/rewards/redeem': {
    post: {
      summary: 'Turn points into a one-time personal coupon',
      tags: ['account'],
      auth: true,
      body: v.redeemInputSchema,
      response: z.object({ coupon: v.redeemResultSchema }),
      status: 201,
    },
  },
  '/me/shipments/{shipmentId}/live': {
    get: {
      summary: 'Live position of my delivery while it is out for delivery (D-205)',
      tags: ['orders'],
      auth: true,
      path: ['shipmentId'],
      response: v.liveTrackingSchema,
    },
  },
  '/me/shipments/{shipmentId}/queue-token': {
    get: {
      summary: 'My queue token today for a ready pickup, if I took one (D-164)',
      tags: ['orders'],
      auth: true,
      path: ['shipmentId'],
      response: z.object({ token: v.queueTokenSchema.nullable() }),
    },
    post: {
      summary: 'Take a queue token at the store for a ready pickup',
      tags: ['orders'],
      auth: true,
      path: ['shipmentId'],
      response: z.object({ token: v.queueTokenSchema }),
    },
  },
  '/me/shipments/{shipmentId}/delivery-slots': {
    get: {
      summary: 'Delivery windows for one of my own-delivery shipments (D-165)',
      tags: ['orders'],
      auth: true,
      path: ['shipmentId'],
      response: z.object({ plan: v.slotPlanSchema }),
    },
    post: {
      summary: 'Book a delivery window',
      tags: ['orders'],
      auth: true,
      path: ['shipmentId'],
      body: v.slotBookInputSchema,
      response: z.object({ plan: v.slotPlanSchema }),
    },
  },
  '/me/shipments/{shipmentId}/slots': {
    get: {
      summary: 'Pickup times for one of my pickup shipments (D-129)',
      tags: ['orders'],
      auth: true,
      path: ['shipmentId'],
      response: z.object({ plan: v.slotPlanSchema }),
    },
    post: {
      summary: 'Book a pickup time',
      tags: ['orders'],
      auth: true,
      path: ['shipmentId'],
      body: v.slotBookInputSchema,
      response: z.object({ plan: v.slotPlanSchema }),
    },
  },
  '/me/preferences': {
    get: {
      summary: 'Notification choices of the signed-in user',
      tags: ['auth'],
      auth: true,
      response: z.object({ preferences: v.notificationPreferencesSchema }),
    },
    patch: {
      summary: 'Change notification choices (WhatsApp, email, push, marketing)',
      tags: ['auth'],
      auth: true,
      body: v.preferencesPatchSchema,
      response: z.object({ preferences: v.notificationPreferencesSchema }),
    },
  },
  '/devices': {
    post: {
      summary: "Register this device's Expo push token",
      tags: ['auth'],
      auth: true,
      body: v.pushTokenRequestSchema,
      status: 204,
    },
    delete: {
      summary: "Forget this device's push token",
      tags: ['auth'],
      auth: true,
      body: v.pushTokenRequestSchema.pick({ token: true }),
      status: 204,
    },
  },
  '/auth/handoff': {
    post: {
      summary:
        'One-time web sign-in URL for a payment or order page (2 minutes; open it in the browser)',
      tags: ['auth'],
      auth: true,
      body: v.handoffRequestSchema,
      response: z.object({ url: z.string(), expiresAt: z.string() }),
    },
  },
};

export function buildOpenApi(serverUrl = '/api/v1') {
  const components = z.toJSONSchema(z.globalRegistry, {
    target: 'openapi-3.0',
    uri: REF,
    unrepresentable: 'any',
  }).schemas;
  return {
    openapi: '3.0.3',
    info: {
      title: 'PenPencil Store API',
      version: '1.0.0',
      description:
        'Money is integer paise (GST-inclusive). Times are ISO-8601 UTC; business dates are IST.',
    },
    servers: [{ url: serverUrl }],
    paths: Object.fromEntries(
      Object.entries(paths).map(([p, ops]) => [
        p,
        Object.fromEntries(Object.entries(ops).map(([m, op]) => [m, operation(op)])),
      ]),
    ),
    components: {
      schemas: clean(components),
      securitySchemes: {
        bearer: {
          type: 'http',
          scheme: 'bearer',
          description: 'Session token from /auth/otp/verify (mobile)',
        },
        cookie: {
          type: 'apiKey',
          in: 'cookie',
          name: 'gk_session',
          description: 'Web session cookie',
        },
      },
    },
  };
}

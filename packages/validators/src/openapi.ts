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
  response?: z.ZodType;
  status?: number;
};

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
  '/products': {
    get: {
      summary: 'List / search products (filtered to the pincode when known)',
      tags: ['catalog'],
      query: v.productListQuerySchema,
      response: v.productListResponseSchema,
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
        grade: z.number().int().min(-2).max(12).optional(),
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
      title: 'Gurukulam Store API',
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

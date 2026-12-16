import { createDelhiveryProvider } from './delhivery';
import { createFakeShippingProvider } from './fake';
import { createManualProvider } from './manual';
import { createShiprocketProvider } from './shiprocket';
import type { ProviderName, ShippingProvider } from './types';

export * from './types';
export { mapDelhiveryStatus, mapShiprocketStatus } from './status-maps';
export {
  createShiprocketProvider,
  parseShiprocketWebhook,
  type ShiprocketConfig,
} from './shiprocket';
export { createDelhiveryProvider, parseDelhiveryWebhook, type DelhiveryConfig } from './delhivery';
export { createManualProvider } from './manual';
export { createFakeShippingProvider, fakeScanBody, fakeShippingToken } from './fake';
export { textPdf } from './pdf';

export interface ShippingEnv {
  /** Comma list of providers staff can book with, first = default: fake,shiprocket,delhivery. */
  SHIPPING_PROVIDERS?: string;
  SHIPROCKET_EMAIL?: string;
  SHIPROCKET_PASSWORD?: string;
  SHIPROCKET_WEBHOOK_TOKEN?: string;
  SHIPROCKET_BASE_URL?: string;
  DELHIVERY_API_TOKEN?: string;
  DELHIVERY_WEBHOOK_TOKEN?: string;
  DELHIVERY_BASE_URL?: string;
  SESSION_SECRET: string;
}

/** The courier providers this deployment can use. Manual entry is always available. */
export interface Shipping {
  /** Providers staff can book with, default first; manual is last. */
  list: ShippingProvider[];
  get(name: string): ShippingProvider | undefined;
  /** The booking default (first configured), or manual when none is. */
  default: ShippingProvider;
}

export function createShipping(env: ShippingEnv): Shipping {
  const names = (env.SHIPPING_PROVIDERS ?? 'fake')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean) as ProviderName[];
  const list: ShippingProvider[] = [];
  for (const n of names) {
    if (n === 'fake') list.push(createFakeShippingProvider({ secret: env.SESSION_SECRET }));
    else if (n === 'shiprocket') {
      if (!env.SHIPROCKET_EMAIL || !env.SHIPROCKET_PASSWORD || !env.SHIPROCKET_WEBHOOK_TOKEN)
        throw new Error(
          'SHIPROCKET_EMAIL, SHIPROCKET_PASSWORD and SHIPROCKET_WEBHOOK_TOKEN are required',
        );
      list.push(
        createShiprocketProvider({
          email: env.SHIPROCKET_EMAIL,
          password: env.SHIPROCKET_PASSWORD,
          webhookToken: env.SHIPROCKET_WEBHOOK_TOKEN,
          baseUrl: env.SHIPROCKET_BASE_URL,
        }),
      );
    } else if (n === 'delhivery') {
      if (!env.DELHIVERY_API_TOKEN || !env.DELHIVERY_WEBHOOK_TOKEN)
        throw new Error('DELHIVERY_API_TOKEN and DELHIVERY_WEBHOOK_TOKEN are required');
      list.push(
        createDelhiveryProvider({
          apiToken: env.DELHIVERY_API_TOKEN,
          webhookToken: env.DELHIVERY_WEBHOOK_TOKEN,
          baseUrl: env.DELHIVERY_BASE_URL,
        }),
      );
    } else if (n !== 'manual') throw new Error(`unknown shipping provider: ${n}`);
  }
  list.push(createManualProvider());
  return { list, get: (n) => list.find((p) => p.name === n), default: list[0]! };
}

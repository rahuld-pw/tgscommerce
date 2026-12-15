import createClient, { type Middleware } from 'openapi-fetch';
import type { components, paths } from './schema';

export type { components, paths };
export type Schemas = components['schemas'];

export interface ApiClientOptions {
  /** e.g. https://store.example.com/api/v1 (mobile) or /api/v1 (web). */
  baseUrl: string;
  /** Mobile: returns the stored session token; web relies on the cookie. */
  getToken?: () => string | null | Promise<string | null>;
  fetch?: typeof globalThis.fetch;
}

/** Typed REST v1 client shared by mobile and any web client code. */
export function createApiClient(opts: ApiClientOptions) {
  const client = createClient<paths>({
    baseUrl: opts.baseUrl,
    fetch: opts.fetch,
    credentials: 'include',
  });
  if (opts.getToken) {
    const auth: Middleware = {
      async onRequest({ request }) {
        const token = await opts.getToken!();
        if (token) request.headers.set('Authorization', `Bearer ${token}`);
        return request;
      },
    };
    client.use(auth);
  }
  return client;
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** ₹ display for paise amounts. */
export function formatInr(paise: number): string {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

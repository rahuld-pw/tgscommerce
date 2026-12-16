# @gk/api-client

Typed client for the REST API (`/api/v1`), used by the mobile app.

- `openapi.json` and `src/schema.d.ts` are **generated** from the Zod schemas in
  `@gk/validators` (`src/api.ts`, `src/catalog.ts`, `src/openapi.ts`). Do not edit them.
- After changing an API schema: `pnpm --filter @gk/api-client generate`. CI fails if the output
  is stale (`generate --check`).
- `createApiClient({ baseUrl, getToken })` wraps `openapi-fetch`; mobile passes the stored
  session token, web relies on the session cookie.

```ts
const api = createApiClient({ baseUrl: `${API_BASE}/api/v1`, getToken });
const { data } = await api.GET('/products', {
  params: { query: { q: 'geometry', pincode: '560094' } },
});
```

Staff and agent endpoints (`/staff/*`, `/agent/drops`, `/shipments/{id}/*`), push tokens (`/devices`) and the web handoff (`/auth/handoff`) are included. Multipart endpoints (open-box, deliver, fail) are documented as `multipart/form-data`; the app posts them with `fetch` and `FormData` because `openapi-fetch` is used for JSON here.

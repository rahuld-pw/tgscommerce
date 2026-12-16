# @gk/mobile

The Gurukulam Store app for Android and iOS: Expo SDK 58, Expo Router, NativeWind 4. One app with three modes, chosen by the signed-in user's roles (`lib/logic.ts`):

- **Shopping** (everyone): location (GPS or pincode), home, categories, search, product and kit pages, schools, cart, checkout, orders (pickup code + QR, delivery OTP, timeline, courier tracking, cancel, returns, refunds), addresses, account.
- **Store mode** (store staff and managers, admins): queue and shipment moves, pickup desk with keypad or QR scanner, stock lookup, cycle counts. Manager-only tasks stay on the web (DECISIONS D-089).
- **Delivery mode** (agents): drops, call and navigate, open-box checklist with photos, OTP with proof photos and GPS, failed attempts, resend OTP.

The app only talks to the REST API through `@gk/api-client` (typed from the OpenAPI document). The server owns all prices, stock and status; the app sends ids, quantities and choices.

## Run

```bash
pnpm --filter @gk/mobile dev
```

Set `EXPO_PUBLIC_API_BASE_URL` in the repo `.env` or your shell (an Android emulator reaches the host as `http://10.0.2.2:3000`; a phone needs your machine's LAN address). Use the seed accounts from the web README: customer `+919900000001` with `FAKE_OTP_CODE`, staff on the "Staff login" tab with `SEED_STAFF_PASSWORD`.

Push notifications and the camera need a development build (`eas build --profile development`), not Expo Go.

## How it fits together

- `lib/api.ts`: the API client. The session token (from `/auth/otp/verify` or `/auth/password`) is in the platform keychain via `expo-secure-store` (`lib/store.ts`) and sent as `Authorization: Bearer`. The guest cart token goes in `X-Cart-Token` and joins the account cart at login. A 401 signs the app out.
- `lib/session.tsx`: user, roles and mode. `lib/location.tsx`: pincode from GPS (`/location/resolve`) or typed, also set on the cart.
- **Payment** opens the web payment page in the system browser through a one-time handoff code (`lib/web.ts`, D-085). There is no native payment SDK. The page links back with `gurukulam://orders/<no>`; otherwise the app polls the checkout session when the browser closes.
- **Push** (`lib/push.ts`): the Expo push token is registered with `POST /api/v1/devices` after login and removed at sign-out (D-086). Tapping a notification opens its `data.url` (`routeForUrl`, which accepts only known screens).
- **Deep links**: `gurukulam://orders/GK-…`, `gurukulam://product/<slug>`, `gurukulam://agent/<shipment id>` and others open the matching screen (Expo Router file routes).
- Images: `<API>/api/v1/media/<key>` (D-087). Strings: `@gk/i18n` (`t.mobile.*` plus the shared web strings).

## Builds and updates

`eas.json` has three profiles: `development`, `preview` and `production`, each with its own `EXPO_PUBLIC_API_BASE_URL` and `APP_VARIANT` (D-090). Run `eas init` once and set `EAS_PROJECT_ID` (needed for push tokens and EAS Update). Moving the backend from Vercel to the VPS is an env change in `eas.json` plus `eas update --channel production`.

```bash
eas build --profile preview --platform android
```

```bash
eas update --channel production --message "API moved"
```

## Checks

`pnpm --filter @gk/mobile typecheck`, `lint` and `test` (Vitest for the pure helpers in `lib/logic.ts`). `npx expo export --platform android --platform ios` bundles both platforms; CI uses it as the compile check.

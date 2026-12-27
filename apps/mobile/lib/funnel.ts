import { api } from './api';

/** Shopping funnel (D-192): a random id per app launch; never the user id. */
const SESSION = Array.from(
  { length: 24 },
  () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)],
).join('');
const sent = new Set<string>();

export type FunnelStep = 'visit' | 'product' | 'cart' | 'checkout' | 'paid';

/** Fire and forget; each step is sent at most once per launch (the server dedupes per day too). */
export function track(step: FunnelStep) {
  if (sent.has(step)) return;
  sent.add(step);
  void api
    .POST('/funnel', { body: { sessionId: SESSION, step, app: true } })
    .catch(() => undefined);
}

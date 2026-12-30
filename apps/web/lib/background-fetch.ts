/** Requests sent with this header skip the activity bar and click guard (D-159, D-205). */
export const BACKGROUND_HEADER = 'X-Gk-Background';

/** A same-origin JSON request made in the background (polling, location sharing). */
export function backgroundFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set(BACKGROUND_HEADER, '1');
  if (init.body) headers.set('Content-Type', 'application/json');
  return fetch(url, { ...init, headers, credentials: 'same-origin', cache: 'no-store' });
}

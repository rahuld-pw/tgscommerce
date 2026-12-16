import * as WebBrowser from 'expo-web-browser';
import { api, call } from './api';
import { APP_SCHEME } from './config';

/**
 * Open a signed-in web page (payment or order page) in the system browser through a one-time
 * handoff code (D-085). Resolves when the browser closes or the page links back to the app.
 */
export async function openSignedIn(next: string): Promise<string | null> {
  const { url } = await call(api.POST('/auth/handoff', { body: { next } }));
  const r = await WebBrowser.openAuthSessionAsync(url, `${APP_SCHEME}://`);
  return r.type === 'success' ? r.url : null;
}

import * as SecureStore from 'expo-secure-store';

/**
 * Small persisted values. The session token lives in the platform keychain/keystore
 * (expo-secure-store); the rest is stored there too for simplicity (all tiny strings).
 */
type Key =
  | 'session_token'
  | 'cart_token'
  | 'mode'
  | 'pincode'
  | 'push_token'
  | 'shop_mode'
  | 'recent_viewed';

const opts: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export const kv = {
  get: (k: Key) => SecureStore.getItemAsync(`gk_${k}`, opts),
  set: (k: Key, v: string) => SecureStore.setItemAsync(`gk_${k}`, v, opts),
  del: (k: Key) => SecureStore.deleteItemAsync(`gk_${k}`, opts),
};

/** In-memory copies so request middleware doesn't hit the keychain each call. */
export const mem: { token: string | null; cartToken: string | null } = {
  token: null,
  cartToken: null,
};

export async function loadMem() {
  [mem.token, mem.cartToken] = await Promise.all([kv.get('session_token'), kv.get('cart_token')]);
}

export async function setToken(token: string | null) {
  mem.token = token;
  if (token) await kv.set('session_token', token);
  else await kv.del('session_token');
}

export async function setCartToken(token: string | null | undefined) {
  if (token === undefined || token === mem.cartToken) return;
  mem.cartToken = token;
  if (token) await kv.set('cart_token', token);
  else await kv.del('cart_token');
}

/**
 * The app talks only to API_BASE_URL, so moving the backend from Vercel to the VPS is an env
 * change plus an OTA update (SPEC §12). Set EXPO_PUBLIC_API_BASE_URL per EAS build profile.
 */
export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://localhost:3000'
).replace(/\/$/, '');
export const API_URL = `${API_BASE_URL}/api/v1`;

/** Catalogue images: the API serves local files and redirects to the bucket otherwise (D-087). */
export const mediaUrl = (key: string | null | undefined) =>
  key ? `${API_URL}/media/${key.split('/').map(encodeURIComponent).join('/')}` : null;

export const APP_SCHEME = 'gurukulam';

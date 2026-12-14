/**
 * The app talks only to API_BASE_URL, so moving the backend from Vercel to the VPS is an env
 * change plus an OTA update (SPEC §12). Set EXPO_PUBLIC_API_BASE_URL per EAS build profile.
 */
export const API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://localhost:3000';

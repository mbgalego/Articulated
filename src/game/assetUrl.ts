/**
 * Base URL the app is served from (Vite `base`): `/` in dev/root hosting,
 * `./` in relative builds (e.g. itch.io embed subfolder). Falls back to `/`
 * outside Vite (unit tests).
 */
export const ASSET_BASE_URL: string = import.meta.env?.BASE_URL ?? '/';

/** Prefixes a public-asset path (with or without leading slash) with ASSET_BASE_URL. */
export function assetUrl(path: string): string {
  return ASSET_BASE_URL + path.replace(/^\/+/, '');
}

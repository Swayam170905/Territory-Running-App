// Tile source, set at build time. No keys live in the repo: a keyed provider
// URL is passed through VITE_TILE_URL in the release build environment only.
export const DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
export const TILE_ERROR_THRESHOLD = 3;
// Cache hint: keep a wider ring of tiles in memory so small pans never refetch.
export const TILE_OPTIONS = { maxZoom: 19, keepBuffer: 4, updateWhenIdle: true };

const escapeHtml = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const validUrl = u => {
  if (!/\{z\}/.test(u) || !/\{x\}/.test(u) || !/\{y\}/.test(u)) return false;
  try {
    const p = new URL(u.replace(/\{(z|x|y)\}/g, '0').replace(/\{s\}/g, 'a'));
    return p.protocol === 'https:' || (p.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(p.hostname));
  } catch { return false; }
};

// Invalid or empty values fall back to the default. The OpenStreetMap credit is
// always shown (the data is OSM's), with the provider credit added in front.
export function resolveTileConfig(env = {}) {
  const url = String(env.VITE_TILE_URL || '').trim(), extra = String(env.VITE_TILE_ATTRIBUTION || '').trim();
  const custom = url && validUrl(url);
  const url2 = custom ? url : DEFAULT_TILE_URL;
  const attribution = custom && extra ? `${escapeHtml(extra)} | ${OSM_ATTRIBUTION}` : OSM_ATTRIBUTION;
  return { url: url2, attribution, custom: !!custom };
}
export const TILE_CONFIG = resolveTileConfig(import.meta.env);

// Counts consecutive tile failures; any loaded tile resets it. Reports a failed
// state once the threshold is reached, and clears it when a tile loads.
export function watchTiles(layer, onChange, threshold = TILE_ERROR_THRESHOLD) {
  let fails = 0, failed = false;
  const set = v => { if (v !== failed) { failed = v; onChange(v); } };
  layer.on('tileerror', () => { fails += 1; if (fails >= threshold) set(true); });
  layer.on('tileload', () => { fails = 0; set(false); });
  return () => { layer.off('tileerror'); layer.off('tileload'); };
}

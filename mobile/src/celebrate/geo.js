// Geometry for the celebration hex trail and the overtake mini-map: H3 res-11 cells along a route, projected
// into a small SVG box (equirectangular with a cos(latitude) x-scale, which is exact enough over a few km).
import { cellToBoundary, gridDisk, gridPathCells, isValidCell, latLngToCell } from '../map/hexes.js';

export const HEX_RES = 11, STAGGER_MS = 120, STAGGER_CAP = 30, HEX_IN_MS = 240, MAX_CELLS = 400;

// Cells the route crossed, in route order, without duplicates. Gaps between GPS fixes are filled with the grid
// path so the trail is continuous; separate segments (pauses) are not joined.
export function routeCells(segments, { res = HEX_RES, max = MAX_CELLS } = {}) {
  const out = [], seen = new Set(), add = c => { if (!seen.has(c)) { seen.add(c); out.push(c); } };
  for (const segment of Array.isArray(segments) ? segments : []) {
    let prev = null;
    for (const [lng, lat] of segment) {
      let cell; try { cell = latLngToCell(lat, lng, res); } catch { continue; }
      if (prev && prev !== cell) { let path; try { path = gridPathCells(prev, cell); } catch { path = [cell]; } path.forEach(add); } else add(cell);
      prev = cell;
      if (out.length >= max) return out.slice(0, max);
    }
  }
  return out;
}

// Delay before each hex appears: 120 ms apart for the first 30, then every other hex snaps in together.
export function staggerDelays(n, { step = STAGGER_MS, cap = STAGGER_CAP } = {}) {
  return Array.from({ length: Math.max(0, n) }, (_, i) => (i < cap ? i * step : cap * step));
}
// When the last hex has finished appearing (0 for an empty trail).
export function staggerEndMs(n, { step = STAGGER_MS, cap = STAGGER_CAP, fade = HEX_IN_MS } = {}) {
  if (!(n > 0)) return 0;
  return (n > cap ? cap * step : (n - 1) * step) + fade;
}

// Fit cells (and optional route lines of [lng, lat]) into a width x height box. Returns SVG point strings.
export function project(cells, { lines = [], width = 300, height = 220, pad = 12 } = {}) {
  const shapes = cells.map(cell => { try { return { cell, ring: cellToBoundary(cell) }; } catch { return null; } }).filter(Boolean);
  const all = [...shapes.flatMap(s => s.ring), ...lines.flat().map(([lng, lat]) => [lat, lng])];
  if (!all.length) return null;
  const lats = all.map(p => p[0]), lngs = all.map(p => p[1]);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  const kx = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180), spanX = Math.max((maxLng - minLng) * kx, 1e-9), spanY = Math.max(maxLat - minLat, 1e-9);
  const scale = Math.min((width - 2 * pad) / spanX, (height - 2 * pad) / spanY);
  const ox = (width - spanX * scale) / 2, oy = (height - spanY * scale) / 2;
  const xy = (lat, lng) => `${(ox + (lng - minLng) * kx * scale).toFixed(1)},${(oy + (maxLat - lat) * scale).toFixed(1)}`;
  return {
    width, height,
    hexes: shapes.map(s => ({ cell: s.cell, points: s.ring.map(([lat, lng]) => xy(lat, lng)).join(' ') })),
    lines: lines.filter(l => l.length > 1).map(l => l.map(([lng, lat]) => xy(lat, lng)).join(' ')),
  };
}

// Mini-map around one cell: the cell and two rings of neighbours, the cell first.
export function miniMap(cell, { width = 120, height = 96 } = {}) {
  if (typeof cell !== 'string' || !isValidCell(cell)) return null;
  let cells; try { cells = gridDisk(cell, 2); } catch { return null; }
  return project([cell, ...cells.filter(c => c !== cell)], { width, height, pad: 4 });
}

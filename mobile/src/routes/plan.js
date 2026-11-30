import { cellToBoundary } from 'h3-js';

// Helpers for the Map's "Plan a route" mode. The server computes the cell chain; this only measures and labels.
export const MAX_WAYPOINTS = 25;
const R = 6371008.8, rad = d => d * Math.PI / 180;
export function haversine(a, b) {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const straightDistance = points => points.reduce((sum, p, i) => (i ? sum + haversine(points[i - 1], p) : 0), 0);
export function addWaypoint(points, { lat, lng }) {
  if (points.length >= MAX_WAYPOINTS || !Number.isFinite(lat) || !Number.isFinite(lng)) return points;
  return [...points, { lat: +lat.toFixed(6), lng: +lng.toFixed(6) }];
}
export function planSummaryText(s) {
  const parts = [s.free && `${s.free} free`, s.mine && `${s.mine} yours`, s.other && `${s.other} other runners’`, s.restricted && `${s.restricted} restricted`].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'No hexes';
}
export const cellRing = cell => { try { return cellToBoundary(cell); } catch { return null; } };

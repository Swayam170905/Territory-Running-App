import { useSyncExternalStore } from 'react';
import { createLocalStore } from '../platform/local-store.js';

// Planned routes live on this phone only, under a per-account key (tr.routes.<userId>), so a shared phone never
// shows one runner's routes to another. Nothing is uploaded: the server only computes the cell chain on request.
export const MAX_ROUTES = 20, MAX_NAME = 40;
const CELL = /^[0-9a-f]{15}$/, ID = /^r-[a-z0-9-]{6,40}$/;
const finite = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
export function cleanName(text) {
  const name = String(text ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (!name) return { error: 'Give this route a name.' };
  if ([...name].length > MAX_NAME) return { error: `Use ${MAX_NAME} characters or fewer.` };
  if ([...name].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return { error: 'Remove special characters from the name.' };
  return { name };
}
function cleanRoute(r) {
  if (!r || !ID.test(r.id) || cleanName(r.name).error) return null;
  const waypoints = Array.isArray(r.waypoints) ? r.waypoints.filter(p => finite(p?.lat, -85, 85) && finite(p?.lng, -180, 180)).slice(0, 25).map(p => ({ lat: p.lat, lng: p.lng })) : [];
  const cells = Array.isArray(r.cells) ? r.cells.filter(c => typeof c === 'string' && CELL.test(c)).slice(0, 3000) : [];
  if (waypoints.length < 2 || !cells.length || !finite(r.distanceM, 1, 50000)) return null;
  return { id: r.id, name: cleanName(r.name).name, waypoints, cells, distanceM: Math.round(r.distanceM), createdAt: typeof r.createdAt === 'string' ? r.createdAt : null };
}
const sanitize = value => ({ routes: (Array.isArray(value?.routes) ? value.routes : []).map(cleanRoute).filter(Boolean).slice(0, MAX_ROUTES) });
const stores = new Map();
export function routeStore(userId) {
  const key = `tr.routes.${userId || 'signed-out'}`;
  if (!stores.has(key)) stores.set(key, createLocalStore({ key, sanitize }));
  return stores.get(key);
}
const EMPTY = { routes: [] }, noop = () => () => {};
export function useRoutes(userId) {
  const store = userId ? routeStore(userId) : null;
  return useSyncExternalStore(store ? store.subscribe : noop, store ? store.get : () => EMPTY).routes;
}
export const findRoute = (userId, id) => (userId && id ? routeStore(userId).get().routes.find(r => r.id === id) || null : null);
// plan: the server's route-plan response. Returns { route } or { error }.
export function saveRoute(userId, { name, waypoints, plan }) {
  const store = routeStore(userId), checked = cleanName(name);
  if (checked.error) return { error: checked.error };
  if (store.get().routes.length >= MAX_ROUTES) return { error: `You can keep ${MAX_ROUTES} routes. Delete one first.` };
  const id = `r-${(globalThis.crypto?.randomUUID?.() || String(Date.now())).toLowerCase()}`.slice(0, 42);
  const route = cleanRoute({ id, name: checked.name, waypoints, cells: (plan?.cells || []).map(c => c.h3 ?? c), distanceM: plan?.distanceM, createdAt: new Date().toISOString() });
  if (!route) return { error: 'Preview the route before saving it.' };
  store.save({ routes: [route, ...store.get().routes] });
  return { route };
}
export function deleteRoute(userId, id) { const store = routeStore(userId); store.save({ routes: store.get().routes.filter(r => r.id !== id) }); }

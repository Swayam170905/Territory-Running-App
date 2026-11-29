import { METRES_PER_MILE, distanceLabel } from '../runs/format.js';

export const MAX_DISTANCE = 100000000;
export const unitName = units => (units === 'mi' ? 'mi' : 'km');
export const gearDistance = (m, units) => distanceLabel(m, units).replace(/\.00(?= )/, '');
export const toInput = (m, units) => (m ? String(Math.round((m / (units === 'mi' ? METRES_PER_MILE : 1000)) * 100) / 100) : '');
export const sortGear = list => [...list].sort((a, b) => Number(!!a.retiredAt) - Number(!!b.retiredAt) || String(b.createdAt).localeCompare(String(a.createdAt)));
export const percent = g => (g.retireAtM > 0 ? Math.min(100, Math.floor((g.distanceM / g.retireAtM) * 100)) : 0);
// State of the mileage bar: ok, soon (80 percent or more) or over (limit reached).
export function wear(g) {
  if (!g.retireAtM) return 'none';
  if (g.distanceM >= g.retireAtM) return 'over';
  return g.distanceM / g.retireAtM >= 0.8 ? 'soon' : 'ok';
}
export function wearText(g, units) {
  const w = wear(g);
  if (w === 'none') return `${gearDistance(g.distanceM, units)} run. No limit set.`;
  if (w === 'over') return `${gearDistance(g.distanceM, units)} of ${gearDistance(g.retireAtM, units)}. Past its limit, time to check them.`;
  return `${gearDistance(g.distanceM, units)} of ${gearDistance(g.retireAtM, units)}. ${gearDistance(g.retireAtM - g.distanceM, units)} left.`;
}
// '' means empty. Returns { value } in metres (null when empty and allowed) or { error }.
export function parseDistance(text, units, { required = false, min = 0 } = {}) {
  const raw = String(text ?? '').trim().replace(',', '.');
  if (!raw) return required ? { error: 'Enter a distance.' } : { value: null };
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return { error: `Use a number such as 500 or 7.5 ${units === 'mi' ? 'miles' : 'km'}.` };
  const value = Math.round(Number(raw) * (units === 'mi' ? METRES_PER_MILE : 1000));
  if (value < min) return { error: `Enter at least ${min} m.` };
  if (value > MAX_DISTANCE) return { error: 'That distance is too large.' };
  return { value };
}

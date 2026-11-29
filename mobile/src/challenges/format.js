import { METRES_PER_MILE } from '../runs/format.js';

// Values are metres (DISTANCE), run counts (RUNS) or distinct cells (HEXES).
export function valueLabel(metric, value, units = 'km') {
  const n = Math.max(0, Number(value) || 0);
  if (metric === 'DISTANCE') return `${(n / (units === 'mi' ? METRES_PER_MILE : 1000)).toFixed(n >= 100000 ? 0 : 1)} ${units === 'mi' ? 'mi' : 'km'}`;
  if (metric === 'RUNS') return `${n} ${n === 1 ? 'run' : 'runs'}`;
  return `${n} ${n === 1 ? 'cell' : 'cells'}`;
}
export const percentOf = (progress, target) => (target > 0 ? Math.min(100, Math.floor(((Number(progress) || 0) / target) * 100)) : 0);
const day = iso => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export function whenLabel(c) {
  if (c.status === 'UPCOMING') return `Starts ${day(c.startsAt)}`;
  if (c.status === 'ENDED') return `Ended ${day(c.endsAt)}`;
  return `Ends ${day(c.endsAt)}`;
}
export const METRIC_NOUN = { DISTANCE: 'distance', RUNS: 'runs', HEXES: 'cells captured' };

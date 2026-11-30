import { METRES_PER_MILE } from '../runs/format.js';
import { valueLabel } from '../challenges/format.js';

export { valueLabel };
export const METRIC_OPTIONS = [{ value: 'DISTANCE', label: 'Distance' }, { value: 'RUNS', label: 'Runs' }, { value: 'HEXES', label: 'Cells' }];
export const PERIOD_OPTIONS = [{ value: 'WEEK', label: 'Week' }, { value: 'MONTH', label: 'Month' }, { value: 'YEAR', label: 'Year' }];
const PERIOD_ADJ = { WEEK: 'Weekly', MONTH: 'Monthly', YEAR: 'Yearly' }, PERIOD_WHEN = { WEEK: 'this week', MONTH: 'this month', YEAR: 'this year' };
const METRIC_NOUN = { DISTANCE: 'distance', RUNS: 'runs', HEXES: 'cells' };
const PERIOD_ORDER = { WEEK: 0, MONTH: 1, YEAR: 2 }, METRIC_ORDER = { DISTANCE: 0, RUNS: 1, HEXES: 2 };
export const MAX_TARGET = 1000000;

export const goalName = g => `${PERIOD_ADJ[g.period]} ${METRIC_NOUN[g.metric]}`;
export const goalWhen = g => PERIOD_WHEN[g.period];
export const goalPercent = g => (g.targetValue > 0 ? Math.min(100, Math.floor(((Number(g.progress) || 0) / g.targetValue) * 100)) : 0);
export const sortGoals = list => [...list].sort((a, b) => PERIOD_ORDER[a.period] - PERIOD_ORDER[b.period] || METRIC_ORDER[a.metric] - METRIC_ORDER[b.metric]);
export const progressText = (g, units) => `${valueLabel(g.metric, g.progress, units)} of ${valueLabel(g.metric, g.targetValue, units)}`;
export const goalSummary = (g, units) => `${goalName(g)}. ${progressText(g, units)}. ${g.completed ? 'Goal reached.' : `${goalPercent(g)} percent done.`}`;
// The goal Home highlights: the unfinished goal closest to done, else the first finished one.
export function featuredGoal(goals) {
  const open = goals.filter(g => !g.completed);
  if (open.length) return open.reduce((best, g) => (goalPercent(g) > goalPercent(best) ? g : best));
  return goals[0] || null;
}
// One sensible first goal: 10 km (or 6 miles) a week.
export const suggestedGoal = units => ({ metric: 'DISTANCE', period: 'WEEK', targetValue: units === 'mi' ? Math.round(6 * METRES_PER_MILE) : 10000 });
export const suggestionLabel = units => (units === 'mi' ? '6 mi a week' : '10 km a week');

export const targetLabel = (metric, units) => (metric === 'DISTANCE' ? `Distance goal (${units === 'mi' ? 'mi' : 'km'})` : metric === 'RUNS' ? 'Number of runs' : 'Cells to capture');
// Returns { value } in API units (metres for distance) or { error }.
export function parseTarget(metric, text, units = 'km') {
  const raw = String(text ?? '').trim().replace(',', '.');
  if (!raw) return { error: 'Enter a target.' };
  if (metric === 'DISTANCE') {
    if (!/^\d+(\.\d{1,2})?$/.test(raw)) return { error: `Use a number such as 10 or 7.5 ${units === 'mi' ? 'miles' : 'km'}.` };
    const value = Math.round(Number(raw) * (units === 'mi' ? METRES_PER_MILE : 1000));
    if (value < 100) return { error: 'Set a target of at least 100 m.' };
    if (value > MAX_TARGET) return { error: `Keep it under ${units === 'mi' ? '620 miles' : '1000 km'}.` };
    return { value };
  }
  if (!/^\d+$/.test(raw)) return { error: 'Use a whole number such as 3.' };
  const value = Number(raw);
  if (value < 1) return { error: 'Set a target of at least 1.' };
  if (value > MAX_TARGET) return { error: 'That target is too large.' };
  return { value };
}

// "Reached" celebrations play once per goal and period; remembered on this device.
const STORE = 'goal-celebrated';
function pad(n) { return String(n).padStart(2, '0'); }
export function periodKey(period, now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth() + 1;
  if (period === 'YEAR') return `${y}`;
  if (period === 'MONTH') return `${y}-${pad(m)}`;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  return `${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}`;
}
export const celebrationKey = (g, now) => `${g.id}:${periodKey(g.period, now)}`;
function readStore() { try { const v = JSON.parse(localStorage.getItem(STORE) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
export const wasCelebrated = key => readStore().includes(key);
export function markCelebrated(key) { try { localStorage.setItem(STORE, JSON.stringify([...new Set([...readStore(), key])].slice(-60))); } catch { /* storage is optional */ } }

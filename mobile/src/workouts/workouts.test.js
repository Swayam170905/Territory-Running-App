import { beforeEach, expect, it } from 'vitest';
import { LIMITS, expandSteps, formatDistance, parseDuration, parseStepValue, stepCue, summary, validateTemplate } from './model.js';
import { advanceTracker, startTracker, trackerProgress } from './engine.js';
import { createLocalStore } from '../platform/local-store.js';
import { deleteWorkout, findWorkout, saveWorkout } from './store.js';
import { createPlanStore } from '../runs/plan-store.js';

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const base = { name: '6 × 400', repeats: 6, work: { kind: 'distance', value: 400 }, recovery: { kind: 'time', value: 90 }, warmup: { kind: 'time', value: 600 }, cooldown: null };
beforeEach(() => localStorage.clear());

it('WORKOUT-VALID parses durations and distances strictly', () => {
  expect(parseDuration('1:30')).toBe(90); expect(parseDuration('90')).toBe(90); expect(parseDuration('1:02:00')).toBe(3720);
  for (const bad of ['', '1:5', '1:60', 'a', '1:2:3:4', '-1']) expect(parseDuration(bad)).toBeNull();
  expect(parseStepValue('distance', '400')).toBe(400); expect(parseStepValue('distance', '400 m')).toBe(400); expect(parseStepValue('distance', '1.5km')).toBe(1500);
  expect(parseStepValue('distance', '1,5')).toBeNull(); expect(formatDistance(1500)).toBe('1.5 km'); expect(formatDistance(2000)).toBe('2 km'); expect(formatDistance(20000)).toBe('20 km'); expect(formatDistance(10500)).toBe('10.5 km'); expect(formatDistance(1234)).toBe('1.23 km');
});

it('WORKOUT-VALID builder rejects bad names, repeats, step ranges and over-long totals with field errors', () => {
  expect(validateTemplate(base).value).toMatchObject({ name: '6 × 400', repeats: 6 });
  expect(validateTemplate({ ...base, name: '  ' }).errors.name).toBeTruthy();
  expect(validateTemplate({ ...base, name: 'x'.repeat(41) }).errors.name).toMatch(/40/);
  expect(validateTemplate({ ...base, name: 'bad\u0007' }).errors.name).toBeTruthy();
  for (const repeats of [0, 31, 2.5, '6']) expect(validateTemplate({ ...base, repeats }).errors.repeats).toBeTruthy();
  expect(validateTemplate({ ...base, work: undefined }).errors.work).toBeTruthy();
  expect(validateTemplate({ ...base, work: { kind: 'time', value: 5 } }).errors.work).toMatch(/0:10/);
  expect(validateTemplate({ ...base, work: { kind: 'distance', value: NaN } }).errors.work).toBeTruthy();
  expect(validateTemplate({ ...base, recovery: { kind: 'pace', value: 60 } }).errors.recovery).toBeTruthy();
  expect(validateTemplate({ ...base, repeats: 30, work: { kind: 'distance', value: 5000 } }).errors.repeats).toMatch(/too long/);
  expect(validateTemplate({ ...base, id: 'DROP TABLE' }).value.id).toBeNull();
});

it('WORKOUT-STEPS expands warm-up, repeats with recovery between (not after the last) and cool-down', () => {
  const steps = expandSteps({ ...base, repeats: 3, cooldown: { kind: 'time', value: 300 } });
  expect(steps.map(s => s.type)).toEqual(['warmup', 'work', 'recovery', 'work', 'recovery', 'work', 'cooldown']);
  expect(stepCue(steps[1])).toBe('Interval 1 of 3. Run 400 metres.');
  expect(stepCue(steps[2])).toBe('Recovery. Easy for 1 minute 30 seconds.');
  expect(summary(base)).toBe('10:00 warm-up · 6 × 400 m / 1:30 recovery');
});

it('WORKOUT-TIMING advances on time and distance boundaries, carries overshoot and finishes once', () => {
  const steps = expandSteps({ name: 'x', repeats: 2, work: { kind: 'distance', value: 400 }, recovery: { kind: 'time', value: 60 } });
  let t = startTracker(), r;
  r = advanceTracker(steps, t, { distanceM: 399, elapsedMs: 100000 }); expect(r.entered).toEqual([]); t = r.tracker;
  r = advanceTracker(steps, t, { distanceM: 410, elapsedMs: 101000 }); expect(r.entered).toEqual([1]); t = r.tracker;
  expect(trackerProgress(steps, t, { distanceM: 450, elapsedMs: 131000 })).toMatchObject({ remaining: 30, position: 2, total: 3 });
  r = advanceTracker(steps, t, { distanceM: 500, elapsedMs: 160999 }); expect(r.entered).toEqual([]);
  r = advanceTracker(steps, t, { distanceM: 500, elapsedMs: 161000 }); expect(r.entered).toEqual([2]); t = r.tracker;
  // The last interval runs from the distance at the recovery's end, not from 800 m.
  r = advanceTracker(steps, t, { distanceM: 899, elapsedMs: 200000 }); expect(r.finished).toBe(false);
  r = advanceTracker(steps, t, { distanceM: 900, elapsedMs: 201000 }); expect(r).toMatchObject({ finished: true, entered: [] }); t = r.tracker;
  expect(advanceTracker(steps, t, { distanceM: 2000, elapsedMs: 900000 })).toMatchObject({ finished: false, entered: [] });
  expect(trackerProgress(steps, t, { distanceM: 0, elapsedMs: 0 }).done).toBe(true);
});

it('WORKOUT-PAUSE a pause freezes the step: active time and distance do not grow, so Resume continues it', () => {
  const steps = expandSteps({ name: 'x', repeats: 1, work: { kind: 'time', value: 120 }, recovery: null });
  let t = advanceTracker(steps, startTracker(), { distanceM: 100, elapsedMs: 60000 }).tracker;
  // While paused the recorder keeps reporting the same active time; a late jump never skips a step.
  for (let i = 0; i < 5; i++) expect(advanceTracker(steps, t, { distanceM: 100, elapsedMs: 60000 }).entered).toEqual([]);
  expect(trackerProgress(steps, t, { distanceM: 100, elapsedMs: 60000 }).remaining).toBe(60);
  expect(advanceTracker(steps, t, { distanceM: 300, elapsedMs: 120000 }).finished).toBe(true);
  // Several boundaries in one late sample announce every step started, in order.
  const many = expandSteps({ name: 'y', repeats: 3, work: { kind: 'time', value: 10 }, recovery: { kind: 'time', value: 10 } });
  t = startTracker();
  expect(advanceTracker(many, t, { distanceM: 0, elapsedMs: 25000 }).entered).toEqual([1, 2]);
});

it('WORKOUT-STORE saves, edits, caps at 20, drops corrupt entries and deletes', () => {
  const s = createLocalStore({ key: 't', storage: memory(), sanitize: v => ({ templates: Array.isArray(v?.templates) ? v.templates : [] }) });
  const first = saveWorkout(base, s).template;
  expect(first.id).toMatch(/^w-[a-z0-9-]+$/); expect(findWorkout(first.id, s).name).toBe('6 × 400');
  expect(saveWorkout({ ...base, id: first.id, name: 'Edited' }, s).template.id).toBe(first.id);
  expect(s.get().templates).toHaveLength(1); expect(findWorkout(first.id, s).name).toBe('Edited');
  expect(saveWorkout({ ...base, repeats: 0 }, s).errors.repeats).toBeTruthy();
  for (let i = 1; i < LIMITS.maxTemplates; i++) saveWorkout({ ...base, name: `W${i}` }, s);
  expect(s.get().templates).toHaveLength(20); expect(saveWorkout({ ...base, name: 'One more' }, s).errors.name).toMatch(/20/);
  deleteWorkout(first.id, s); expect(findWorkout(first.id, s)).toBeNull();
});

it('WORKOUT-STORE sanitises what it reads from localStorage', async () => {
  const { workoutStore } = await import('./store.js');
  localStorage.setItem('tr.workouts.v1', JSON.stringify({ templates: [{ id: 'w-aaaaaaaa', ...base }, { id: 'w-aaaaaaaa', ...base }, { id: 'w-bbbbbbbb', name: '', repeats: 1, work: base.work }, 'junk'] }));
  workoutStore.reset();
  expect(workoutStore.get().templates.map(t => t.id)).toEqual(['w-aaaaaaaa']);
  localStorage.setItem('tr.workouts.v1', '{not json'); workoutStore.reset();
  expect(workoutStore.get().templates).toEqual([]);
});

it('WORKOUT-PLAN binds once per run, announces the first step, persists the tracker and survives a restart', () => {
  const storage = memory(), plans = createPlanStore({ storage });
  const tpl = validateTemplate({ ...base, id: 'w-12345678', repeats: 2, warmup: { kind: 'time', value: 60 } }).value;
  expect(plans.bind('run-1', { workout: tpl, paceTarget: { minSecPerKm: 300, maxSecPerKm: 360 } })).toBe(true);
  expect(plans.bind('run-1', { workout: null })).toBe(false);
  expect(plans.advance('run-1', { distanceM: 0, elapsedMs: 1000 }).entered.map(s => s.type)).toEqual(['warmup']);
  expect(plans.advance('run-1', { distanceM: 10, elapsedMs: 2000 }).entered).toEqual([]);
  expect(plans.advance('other-run', { distanceM: 10, elapsedMs: 90000 }).entered).toEqual([]);
  expect(plans.advance('run-1', { distanceM: 200, elapsedMs: 61000 }).entered.map(s => s.type)).toEqual(['work']);
  const restarted = createPlanStore({ storage });
  expect(restarted.getSnapshot()).toMatchObject({ runId: 'run-1', paceTarget: { minSecPerKm: 300 }, workout: { tracker: { index: 1 }, started: true } });
  restarted.clear(); expect(createPlanStore({ storage }).getSnapshot().runId).toBeNull();
});

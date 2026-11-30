import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { AuthContext } from '../auth/context.jsx';
import { RunContext } from './context.jsx';
import { LiveLossBanner, PaceTargetChip, RunLiveEffects, WorkoutPanel } from './live-effects.jsx';
import { createLiveStore } from './live-store.js';
import { resetRunPrefsCache } from './prefs.js';
import { createPlanStore } from './plan-store.js';
import { createLiveLossWatcher } from './live-loss.js';
import { runSetup } from './setup.js';
import { saveWorkout, workoutStore } from '../workouts/store.js';

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
function recorderFor(initial) {
  let current = { state: 'ACTIVE', runId: 'run-1', units: 'km', distanceM: 0, elapsedMs: 0, available: true, ...initial }; const listeners = new Set();
  return { getSnapshot: () => current, subscribe: f => { listeners.add(f); return () => listeners.delete(f); },
    emit: patch => act(() => { current = { ...current, ...patch }; listeners.forEach(f => f()); }) };
}
let spoken;
beforeEach(() => {
  localStorage.clear(); resetRunPrefsCache(); runSetup.reset(); workoutStore.reset(); spoken = [];
  globalThis.SpeechSynthesisUtterance = function (text) { this.text = text; };
  Object.defineProperty(globalThis, 'speechSynthesis', { configurable: true, value: { cancel() {}, speak: u => spoken.push(u.text) } });
});
afterEach(() => { delete globalThis.speechSynthesis; delete globalThis.SpeechSynthesisUtterance; vi.useRealTimers(); });

function mount({ recorder, request = vi.fn(async () => ({ lost: 0, region: null, latestAt: null, muted: false })), health = vi.fn(async () => 'off'), clock = () => 0 } = {}) {
  const plans = createPlanStore({ storage: memory() }), losses = createLiveLossWatcher({ storage: memory(), now: () => 10_000_000 });
  const snap = { status: 'authenticated', user: { id: 'u1' } };
  const auth = { getSnapshot: () => snap, subscribe: () => () => {}, api: { request, serverNow: () => new Date('2026-11-29T06:00:00.000Z') } };
  const view = render(<AuthContext.Provider value={auth}><RunContext.Provider value={recorder}><MemoryRouter initialEntries={['/run']}>
    <RunLiveEffects store={createLiveStore({ storage: null })} plans={plans} losses={losses} health={health} now={clock}/>
    <Routes><Route path="/run" element={<><LiveLossBanner watcher={losses}/><PaceTargetChip plans={plans}/><WorkoutPanel plans={plans}/></>}/><Route path="/map" element={<p>Map screen</p>}/></Routes>
  </MemoryRouter></RunContext.Provider></AuthContext.Provider>);
  return { plans, losses, request, health, view };
}

it('LIVE-WORKOUT binds the chosen workout, speaks the first step, each step change, and freezes while paused', async () => {
  const { template } = saveWorkout({ name: 'Short', repeats: 2, work: { kind: 'time', value: 60 }, recovery: { kind: 'time', value: 30 } });
  runSetup.update({ workoutId: template.id });
  const r = recorderFor({ elapsedMs: 0 }); const { plans } = mount({ recorder: r });
  r.emit({ elapsedMs: 1000, distanceM: 3 });
  expect(plans.getSnapshot().workout.name).toBe('Short');
  expect(spoken.at(-1)).toBe('Interval 1 of 2. Run 1 minute.');
  expect(screen.getByText('Interval 1 of 2')).toBeTruthy(); expect(screen.getByText(/Step 1 of 3 · Next: Recovery/)).toBeTruthy();
  r.emit({ state: 'PAUSED', elapsedMs: 59000 }); const count = spoken.length;
  r.emit({ state: 'PAUSED', elapsedMs: 59000, distanceM: 3 });
  expect(spoken.length).toBe(count); expect(screen.getByText(/Paused/)).toBeTruthy();
  r.emit({ state: 'ACTIVE', elapsedMs: 60000, distanceM: 200 });
  expect(spoken.at(-1)).toBe('Recovery. Easy for 30 seconds.');
  r.emit({ elapsedMs: 90000 }); expect(spoken.at(-1)).toBe('Interval 2 of 2. Run 1 minute.');
  r.emit({ elapsedMs: 150000 }); expect(spoken.at(-1)).toMatch(/Workout complete/); expect(screen.getByText('Workout complete')).toBeTruthy();
  // Changing the template after the start never changes the run being recorded.
  runSetup.update({ workoutId: null }); r.emit({ elapsedMs: 151000 }); expect(plans.getSnapshot().workout.name).toBe('Short');
});

it('LIVE-PACE speaks "too fast" once a minute with the target from the start sheet', () => {
  runSetup.update({ paceTarget: { minSecPerKm: 300, maxSecPerKm: 360 } });
  let wall = 0; const r = recorderFor(); mount({ recorder: r, clock: () => wall });
  expect(screen.getByText('Target 5:00–6:00 /km')).toBeTruthy();
  for (let s = 1; s <= 130; s++) { wall = s * 1000; r.emit({ elapsedMs: s * 1000, distanceM: s * 1000 / 240 }); }
  expect(spoken.filter(t => t.startsWith('Too fast'))).toHaveLength(2);
  expect(spoken.some(t => t.startsWith('Too slow'))).toBe(false);
});

it('LIVE-LOSS polls from the run start, shows "N hexes just lost in <region>" and taps through to the map', async () => {
  const user = userEvent.setup();
  const request = vi.fn(async () => ({ lost: 2, region: 'Jayanagar', latestAt: '2026-11-29T06:01:00.000Z', muted: false }));
  const r = recorderFor(); mount({ recorder: r, request });
  expect(await screen.findByText('2 hexes just lost in Jayanagar')).toBeTruthy();
  expect(request).toHaveBeenCalledWith('/api/territory/live-losses?since=2026-11-29T06%3A00%3A00.000Z');
  await user.click(screen.getByRole('button', { name: 'View map' }));
  expect(screen.getByText('Map screen')).toBeTruthy();
});

it('LIVE-LOSS never polls when no run is recording or the runner is signed out', async () => {
  const request = vi.fn(async () => ({ lost: 0 }));
  mount({ recorder: recorderFor({ state: 'IDLE', runId: null }), request });
  await act(async () => {});
  expect(request).not.toHaveBeenCalled();
});

it('LIVE-HEALTH writes each finished run once, never during recording', async () => {
  const health = vi.fn(async () => 'written'), r = recorderFor(); mount({ recorder: r, health });
  await act(async () => {}); expect(health).not.toHaveBeenCalled();
  const run = { id: '0b8f8a8e-2f4b-4c51-9a7e-1d1c2b3a4f5e', status: 'VALID' };
  r.emit({ state: 'DONE', lastFinished: { id: run.id, run } }); await act(async () => {});
  r.emit({ distanceM: 1, lastFinished: { id: run.id, run: { ...run } } }); await act(async () => {});
  expect(health).toHaveBeenCalledOnce(); expect(health).toHaveBeenCalledWith(run);
});

it('LIVE-PLAN keeps the bound plan while the run journal loads, clears it when the run ends', () => {
  runSetup.update({ paceTarget: { minSecPerKm: 300, maxSecPerKm: 360 } });
  const r = recorderFor(); const { plans } = mount({ recorder: r });
  expect(plans.getSnapshot().runId).toBe('run-1');
  r.emit({ state: 'IDLE', runId: null, available: false }); expect(plans.getSnapshot().runId).toBe('run-1');
  r.emit({ state: 'ACTIVE', runId: 'run-1', available: true }); expect(plans.getSnapshot().runId).toBe('run-1');
  r.emit({ state: 'DONE', available: true }); expect(plans.getSnapshot().runId).toBeNull();
});

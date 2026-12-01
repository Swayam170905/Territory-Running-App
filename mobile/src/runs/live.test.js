import { expect, it, vi } from 'vitest';
import { addLap, advance, cueText, createWakeLock, emptyLive, resetFor, speak, splitPace } from './live.js';
import { createLiveStore } from './live-store.js';

const start = (units = 'km') => resetFor(emptyLive(), 'run-1', units);

it('RUN-SPLIT crossing a km interpolates the time and the next split starts from there', () => {
  let s = start();
  s = advance(s, { distanceM: 900, elapsedMs: 270000 }).state;
  const r = advance(s, { distanceM: 1100, elapsedMs: 330000 });
  expect(r.crossed).toEqual([{ index: 1, durationMs: 300000, totalMs: 300000 }]);
  const second = advance(r.state, { distanceM: 2000, elapsedMs: 600000 });
  expect(second.crossed[0]).toMatchObject({ index: 2, totalMs: 600000 });
  expect(second.crossed[0].durationMs).toBe(300000);
  expect(splitPace(second.crossed[0], 'km')).toBe(300);
});
it('RUN-SPLIT one sample can complete several units, and miles use 1609.344 m', () => {
  expect(advance(start(), { distanceM: 3100, elapsedMs: 930000 }).crossed.map(c => c.index)).toEqual([1, 2, 3]);
  expect(advance(start('mi'), { distanceM: 1609, elapsedMs: 1000 }).crossed).toEqual([]);
  expect(advance(start('mi'), { distanceM: 1610, elapsedMs: 1000 }).crossed).toHaveLength(1);
});
it('RUN-SPLIT ignores samples that go backwards or are not numbers', () => {
  const s = advance(start(), { distanceM: 500, elapsedMs: 100000 }).state;
  expect(advance(s, { distanceM: 400, elapsedMs: 110000 }).state).toBe(s);
  expect(advance(s, { distanceM: NaN, elapsedMs: 110000 }).crossed).toEqual([]);
});
it('RUN-LAP a lap records distance and time since the last lap and does not affect km splits', () => {
  let s = advance(start(), { distanceM: 400, elapsedMs: 120000 }).state;
  s = addLap(s);
  s = advance(s, { distanceM: 1200, elapsedMs: 360000 }).state;
  s = addLap(s);
  expect(s.laps).toEqual([{ index: 1, distanceM: 400, durationMs: 120000, totalMs: 120000 }, { index: 2, distanceM: 800, durationMs: 240000, totalMs: 360000 }]);
  expect(s.splits).toHaveLength(1);
  expect(addLap(s)).toBe(s);
});
it('RUN-CUE spoken text names the distance, total time and pace', () => {
  expect(cueText({ index: 1, durationMs: 330000, totalMs: 330000 }, 'km')).toBe('1 kilometre. Time 5 minutes 30 seconds. Pace 5 minutes 30 seconds per kilometre.');
  expect(cueText({ index: 5, durationMs: 300000, totalMs: 3700000 }, 'mi')).toMatch(/^5 miles\. Time 1 hour 1 minute 40 seconds\./);
});
it('RUN-CUE speak cancels queued speech, and reports false when voice is unavailable or throws', () => {
  const synth = { cancel: vi.fn(), speak: vi.fn() }, Utterance = vi.fn(function (text) { this.text = text; });
  expect(speak('hi', synth, Utterance)).toBe(true); expect(synth.cancel).toHaveBeenCalled(); expect(synth.speak.mock.calls[0][0].text).toBe('hi');
  expect(speak('hi', undefined, Utterance)).toBe(false);
  expect(speak('hi', { cancel() { throw Error('x'); }, speak() {} }, Utterance)).toBe(false);
});

function wakeEnv(visibility = 'visible') {
  const listeners = {}, locks = [];
  const nav = { wakeLock: { request: vi.fn(async () => { const l = { release: vi.fn(async () => {}), addEventListener: vi.fn() }; locks.push(l); return l; }) } };
  const doc = { visibilityState: visibility, addEventListener: (n, f) => { listeners[n] = f; }, removeEventListener: n => { delete listeners[n]; } };
  return { nav, doc, listeners, locks };
}
it('RUN-WAKE acquires a screen lock, re-requests when the app becomes visible again, and releases', async () => {
  const e = wakeEnv(), lock = createWakeLock(e);
  await lock.acquire(); expect(e.nav.wakeLock.request).toHaveBeenCalledWith('screen');
  e.listeners.visibilitychange(); await Promise.resolve(); expect(e.nav.wakeLock.request).toHaveBeenCalledTimes(1);
  lock.release(); expect(e.locks[0].release).toHaveBeenCalled(); expect(e.listeners.visibilitychange).toBeUndefined();
});
it('RUN-WAKE never throws when unsupported or denied', async () => {
  expect(createWakeLock({ nav: {}, doc: {} }).supported).toBe(false);
  await createWakeLock({ nav: {}, doc: {} }).acquire();
  const denied = { wakeLock: { request: vi.fn(async () => { throw new DOMException('no', 'NotAllowedError'); }) } };
  await expect(createWakeLock({ nav: denied, doc: { visibilityState: 'visible', addEventListener() {} } }).acquire()).resolves.toBeUndefined();
});

it('RUN-SPLIT the store keeps splits across a restart for the same run and drops them for another run', () => {
  const data = new Map(), storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) };
  const first = createLiveStore({ storage });
  first.sample({ runId: 'a', units: 'km', distanceM: 1500, elapsedMs: 450000 });
  const again = createLiveStore({ storage });
  again.sample({ runId: 'a', units: 'km', distanceM: 1600, elapsedMs: 480000 });
  expect(again.getSnapshot().splits).toHaveLength(1);
  again.sample({ runId: 'b', units: 'km', distanceM: 100, elapsedMs: 30000 });
  expect(again.getSnapshot().splits).toHaveLength(0);
  again.clear(); expect(data.size).toBe(0);
});

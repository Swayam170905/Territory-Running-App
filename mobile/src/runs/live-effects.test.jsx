import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { RunContext } from './context.jsx';
import { LapButton, LivePanel, RunLiveEffects } from './live-effects.jsx';
import { createLiveStore } from './live-store.js';
import { resetRunPrefsCache, saveRunPrefs } from './prefs.js';
import { RunSettings } from '../pages/settings-pages.jsx';

function recorderFor(initial) {
  let current = { state: 'ACTIVE', runId: 'run-1', units: 'km', distanceM: 0, elapsedMs: 0, ...initial }; const listeners = new Set();
  return { getSnapshot: () => current, subscribe: f => { listeners.add(f); return () => listeners.delete(f); },
    emit: patch => act(() => { current = { ...current, ...patch }; listeners.forEach(f => f()); }) };
}
let spoken, locks;
beforeEach(() => {
  localStorage.clear(); resetRunPrefsCache(); spoken = []; locks = [];
  globalThis.SpeechSynthesisUtterance = function (text) { this.text = text; };
  Object.defineProperty(globalThis, 'speechSynthesis', { configurable: true, value: { cancel() {}, speak: u => spoken.push(u.text) } });
  Object.defineProperty(globalThis.navigator, 'wakeLock', { configurable: true, value: { request: vi.fn(async () => { const l = { release: vi.fn(async () => {}), addEventListener() {} }; locks.push(l); return l; }) } });
});
afterEach(() => { delete globalThis.speechSynthesis; delete globalThis.SpeechSynthesisUtterance; });
const mount = (recorder, store, extra = null) => render(<RunContext.Provider value={recorder}><MemoryRouter><RunLiveEffects store={store}/>{extra}</MemoryRouter></RunContext.Provider>);

it('RUN-WAKE keeps the screen on while recording by default and releases when the run ends', async () => {
  const r = recorderFor(); mount(r, createLiveStore({ storage: null }));
  await act(async () => {}); expect(navigator.wakeLock.request).toHaveBeenCalledWith('screen');
  r.emit({ state: 'DONE' }); expect(locks[0].release).toHaveBeenCalled();
});
it('RUN-WAKE does nothing when the runner turned keep-screen-on off', async () => {
  saveRunPrefs({ keepAwake: false }); mount(recorderFor(), createLiveStore({ storage: null }));
  await act(async () => {}); expect(navigator.wakeLock.request).not.toHaveBeenCalled();
});
it('RUN-CUE is silent by default; speaks once per km when enabled and not while paused', async () => {
  const r = recorderFor(), store = createLiveStore({ storage: null }); mount(r, store);
  r.emit({ distanceM: 1200, elapsedMs: 360000 }); expect(spoken).toEqual([]);
  act(() => { saveRunPrefs({ audioCues: true }); });
  r.emit({ distanceM: 1900, elapsedMs: 560000 }); expect(spoken).toEqual([]);
  r.emit({ distanceM: 2100, elapsedMs: 620000 }); expect(spoken).toHaveLength(1); expect(spoken[0]).toMatch(/^2 kilometres/);
  r.emit({ distanceM: 2600, elapsedMs: 760000 }); expect(spoken).toHaveLength(1);
  r.emit({ state: 'PAUSED', distanceM: 3100, elapsedMs: 800000 }); expect(spoken).toHaveLength(1);
});
it('RUN-CUE a run keeps recording when voice is unavailable', () => {
  delete globalThis.speechSynthesis; saveRunPrefs({ audioCues: true });
  const r = recorderFor(); mount(r, createLiveStore({ storage: null }));
  expect(() => r.emit({ distanceM: 1100, elapsedMs: 300000 })).not.toThrow();
});
it('RUN-LAP live splits panel and Lap button are hidden until enabled, then list splits and laps', async () => {
  const r = recorderFor(), store = createLiveStore({ storage: null }), user = userEvent.setup();
  mount(r, store, <><LivePanel store={store}/><LapButton store={store}/></>);
  expect(screen.queryByRole('button', { name: 'Lap' })).not.toBeInTheDocument();
  act(() => { saveRunPrefs({ liveSplits: true }); });
  expect(screen.getByText(/Splits appear after your first km/)).toBeVisible();
  r.emit({ distanceM: 1100, elapsedMs: 330000 });
  expect(screen.getByText('km 1')).toBeVisible(); expect(screen.getByText('5:00 /km')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Lap' }));
  expect(screen.getByText('Lap 1')).toBeVisible();
});
it('RUN-PREF settings expose four switches: only keep screen on is on by default, and each persists', async () => {
  const user = userEvent.setup(); render(<RunSettings/>);
  const names = ['Keep screen on while recording', 'Auto-pause when stopped', 'Voice cue every distance unit', 'Live splits and laps'];
  expect(names.map(n => screen.getByRole('switch', { name: n }).checked)).toEqual([true, false, false, false]);
  await user.click(screen.getByRole('switch', { name: 'Auto-pause when stopped' }));
  await user.click(screen.getByRole('switch', { name: 'Keep screen on while recording' }));
  expect(JSON.parse(localStorage.getItem('tr.run.prefs'))).toEqual({ autoPause: true, audioCues: false, liveSplits: false, keepAwake: false });
});

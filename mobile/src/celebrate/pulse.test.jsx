import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { latLngToCell } from '../map/hexes.js';
import { writeFeedbackPrefs } from '../ui/feedback-prefs.js';
import { createLiveLossWatcher } from '../runs/live-loss.js';
import { LiveLossBanner } from '../runs/live-effects.jsx';
import OvertakePulse, { PULSE_MS } from './pulse.jsx';

const cell = latLngToCell(52.37, 4.89, 11);
let vibrate, reduced;
beforeEach(() => {
  localStorage.clear(); reduced = false;
  vibrate = vi.fn(() => true); Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
  vi.stubGlobal('matchMedia', query => ({ matches: reduced && query.includes('reduce'), addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { delete navigator.vibrate; vi.unstubAllGlobals(); vi.useRealTimers(); });

it('pulses the lost hex in Ember for exactly 1.2 s with one thwump haptic and never a sound', () => {
  vi.useFakeTimers();
  const audio = vi.fn(); vi.stubGlobal('AudioContext', audio);
  render(<OvertakePulse cell={cell}/>);
  const map = screen.getByRole('img', { name: /hex you just lost/ });
  expect(map).toHaveClass('is-pulsing'); expect(map.style.getPropertyValue('--pulse-ms')).toBe('1200ms');
  expect(map.querySelector('.overtake-lost')).toBeTruthy(); expect(map.querySelectorAll('.overtake-cell')).toHaveLength(18);
  expect(vibrate).toHaveBeenCalledTimes(1); expect(vibrate).toHaveBeenCalledWith([32, 50, 14]);
  act(() => vi.advanceTimersByTime(PULSE_MS - 1)); expect(map).toHaveClass('is-pulsing');
  act(() => vi.advanceTimersByTime(1)); expect(map).not.toHaveClass('is-pulsing');
  expect(vibrate).toHaveBeenCalledTimes(1); expect(audio).not.toHaveBeenCalled();
});
it('reduced motion: the Ember cell shows still and no haptic plays', () => {
  reduced = true;
  render(<OvertakePulse cell={cell}/>);
  expect(screen.getByRole('img', { name: /hex you just lost/ })).not.toHaveClass('is-pulsing');
  expect(vibrate).not.toHaveBeenCalled();
});
it('the Haptic feedback switch silences the thwump but keeps the pulse', () => {
  writeFeedbackPrefs({ haptics: false });
  render(<OvertakePulse cell={cell}/>);
  expect(screen.getByRole('img', { name: /hex you just lost/ })).toHaveClass('is-pulsing'); expect(vibrate).not.toHaveBeenCalled();
});
it('an invalid cell renders nothing', () => {
  const { container } = render(<OvertakePulse cell="nope"/>);
  expect(container).toBeEmptyDOMElement();
});
it('the live-loss banner loads the pulse for the lost cell and replays it for each new banner', async () => {
  const mem = new Map(), storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
  let now = 1_000_000; const watcher = createLiveLossWatcher({ storage, now: () => now });
  watcher.start('run-1', '2026-11-29T06:00:00.000Z');
  render(<MemoryRouter><LiveLossBanner watcher={watcher}/></MemoryRouter>);
  act(() => { watcher.apply({ lost: 2, region: 'Jordaan', cell, latestAt: null }); });
  expect(screen.getByText('2 hexes just lost in Jordaan')).toBeTruthy();
  expect(await screen.findByRole('img', { name: /hex you just lost/ })).toHaveClass('is-pulsing');
  expect(vibrate).toHaveBeenCalledTimes(1);
  act(() => { watcher.dismiss(); now += 61_000; watcher.apply({ lost: 1, cell }); });
  await screen.findByRole('img', { name: /hex you just lost/ }); expect(vibrate).toHaveBeenCalledTimes(2);
  // An older server without the cell still shows the banner, just without the mini-map.
  act(() => { watcher.dismiss(); now += 61_000; watcher.apply({ lost: 1 }); });
  expect(screen.getByText('1 hex just lost in Jordaan')).toBeTruthy(); expect(screen.queryByRole('img', { name: /hex you just lost/ })).toBeNull();
});

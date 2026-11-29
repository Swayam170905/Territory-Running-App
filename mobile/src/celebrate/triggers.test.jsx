// The run summary asks for the takeovers; zero hexes and first-time records never do.
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { AuthContext } from '../auth/context.jsx';
import { ClaimResult } from '../runs/claim.jsx';
import { NewRecordsMoment } from '../stats/pages.jsx';
import { SettingsPage, SoundsHapticsPage } from '../pages/settings-pages.jsx';
import { FEEDBACK_KEY, readFeedbackPrefs } from '../ui/feedback-prefs.js';
import { createCelebrationManager } from './manager.js';

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
function mount(ui, request = vi.fn(async () => ({}))) {
  const state = { status: 'authenticated', user: { id: 'me', displayName: 'Mira', email: 'm@example.test', emailVerified: true } };
  const auth = { getSnapshot: () => state, subscribe: () => () => {}, api: { request } };
  return render(<AuthContext.Provider value={auth}><MemoryRouter>{ui}</MemoryRouter></AuthContext.Provider>);
}
const claim = claimed => async () => ({ runId: 'r1', status: 'VALID', distanceM: 4000, claim: { claimed, captured: claimed, capturedFromOthers: 0, refreshed: 0, onCooldown: 0, restricted: 0, lost: 0, heldNow: claimed } });
let vibrate;
beforeEach(() => { localStorage.clear(); vibrate = vi.fn(() => true); Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true }); });
afterEach(() => { delete navigator.vibrate; });

it('the run summary asks for the hex-capture takeover once a validated run claimed hexes', async () => {
  const manager = createCelebrationManager({ storage: memory() });
  mount(<ClaimResult runId="r1" title="Run saved" manager={manager}/>, vi.fn(claim(47)));
  await waitFor(() => expect(manager.getSnapshot().current).toEqual({ kind: 'hexes', key: 'hexes:r1', runId: 'r1', claimed: 47 }));
  expect(screen.getByRole('heading', { level: 1, name: 'Run saved' })).toBeTruthy();
});
it('zero hexes keeps the normal summary with no takeover; run detail (no title) never asks', async () => {
  const manager = createCelebrationManager({ storage: memory() });
  mount(<ClaimResult runId="r1" title="Run saved" manager={manager}/>, vi.fn(claim(0)));
  expect(await screen.findByRole('region', { name: 'Territory result' })).toBeTruthy();
  expect(manager.getSnapshot().current).toBeNull();
  const detail = createCelebrationManager({ storage: memory() });
  mount(<ClaimResult runId="r2" manager={detail}/>, vi.fn(claim(9)));
  await waitFor(() => expect(screen.getAllByRole('region', { name: 'Territory result' })).toHaveLength(2));
  expect(detail.getSnapshot().current).toBeNull();
});
it('a beaten record asks for the personal-best takeover (which owns the haptic); first-time records keep the quiet block', async () => {
  const manager = createCelebrationManager({ storage: memory() });
  const best = { kind: 'fastest5k', distanceM: 5000, durationS: 1490, paceSecondsPerKm: 298, first: false };
  mount(<NewRecordsMoment runId="r1" units="mi" manager={manager}/>, vi.fn(async () => ({ runId: 'r1', firstRun: false, records: [best] })));
  await waitFor(() => expect(manager.getSnapshot().current).toMatchObject({ kind: 'pb', key: 'pb:r1', units: 'mi', records: [best] }));
  expect(screen.getByRole('region', { name: 'New personal record' })).toBeTruthy(); expect(vibrate).not.toHaveBeenCalled();
  const quiet = createCelebrationManager({ storage: memory() });
  mount(<NewRecordsMoment runId="r2" manager={quiet}/>, vi.fn(async () => ({ runId: 'r2', firstRun: false, records: [{ ...best, first: true }] })));
  await waitFor(() => expect(vibrate).toHaveBeenCalledWith([14, 40, 14]));
  expect(quiet.getSnapshot().current).toBeNull();
});

it('Settings links to Sounds and haptics; both switches default on, save per device and read back', async () => {
  const user = userEvent.setup();
  mount(<SettingsPage/>);
  expect(screen.getByRole('link', { name: /Sounds and haptics/ })).toHaveAttribute('href', '/settings/sounds');
  mount(<SoundsHapticsPage/>);
  expect(screen.getByRole('heading', { level: 1, name: 'Sounds and haptics' })).toBeTruthy();
  const sounds = screen.getByRole('switch', { name: 'Celebration sounds' }), haptics = screen.getByRole('switch', { name: 'Haptic feedback' });
  expect(sounds).toBeChecked(); expect(haptics).toBeChecked();
  await user.click(sounds); expect(sounds).not.toBeChecked(); expect(readFeedbackPrefs()).toEqual({ sounds: false, haptics: true });
  await user.click(haptics); expect(haptics).not.toBeChecked(); expect(readFeedbackPrefs()).toEqual({ sounds: false, haptics: false });
  expect(JSON.parse(localStorage.getItem(FEEDBACK_KEY))).toEqual({ sounds: false, haptics: false });
  await user.click(sounds); expect(readFeedbackPrefs().sounds).toBe(true);
});

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { createLocalStore } from '../platform/local-store.js';
import { createHealthConnect, healthPrefs, syncFinishedRun, workoutRecord } from './health-connect.js';
import { IntegrationsPage } from './pages.jsx';

const id = '0b8f8a8e-2f4b-4c51-9a7e-1d1c2b3a4f5e';
const run = (o = {}) => ({ id, status: 'VALID', startedAt: '2026-11-29T06:00:00.000Z', endedAt: '2026-11-29T06:30:00.000Z', distanceM: 5012.4, durationS: 1790, ...o });
const memoryPrefs = initial => {
  const m = new Map(initial ? [['tr.health', JSON.stringify(initial)]] : []);
  return createLocalStore({ key: 'tr.health', storage: { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) },
    sanitize: v => ({ enabled: v?.enabled === true, enabledAt: v?.enabledAt ?? null, written: v?.written ?? [] }) });
};
const fakeHc = (o = {}) => ({ availability: vi.fn(async () => ({ available: true, reason: null })), permission: vi.fn(async () => 'granted'), request: vi.fn(async () => 'granted'),
  openSettings: vi.fn(async () => {}), write: vi.fn(async () => ({ written: 2 })), ...o });
beforeEach(() => localStorage.clear());

it('HEALTH-TOGGLE is off by default and nothing is written while off', async () => {
  healthPrefs.reset();
  expect(healthPrefs.get()).toEqual({ enabled: false, enabledAt: null, written: [] });
  const hc = fakeHc();
  expect(await syncFinishedRun(run(), { hc, prefs: memoryPrefs() })).toBe('off');
  expect(hc.availability).not.toHaveBeenCalled(); expect(hc.write).not.toHaveBeenCalled();
});

it('HEALTH-WRITE writes one VALID run once with distance, duration, start and end, keyed by run id', async () => {
  const hc = fakeHc(), prefs = memoryPrefs({ enabled: true, enabledAt: '2026-11-29T05:00:00.000Z' });
  expect(await syncFinishedRun(run(), { hc, prefs })).toBe('written');
  expect(hc.write).toHaveBeenCalledWith({ clientRecordId: `territory-run:${id}`, startTime: '2026-11-29T06:00:00.000Z', endTime: '2026-11-29T06:30:00.000Z', distanceM: 5012, durationS: 1790, title: 'Territory run' });
  expect(await syncFinishedRun(run(), { hc, prefs })).toBe('already'); expect(hc.write).toHaveBeenCalledOnce();
  for (const bad of [run({ status: 'INVALID' }), run({ status: 'PENDING_VALIDATION' }), run({ distanceM: 0 }), run({ endedAt: '2026-11-29T05:00:00.000Z' }), run({ id: 'x' }), null])
    expect(workoutRecord(bad)).toBeNull();
  expect(await syncFinishedRun(run({ id: id.replace('0b', '1b'), status: 'INVALID' }), { hc, prefs })).toBe('skipped');
  expect(await syncFinishedRun(run({ id: id.replace('0b', '2b'), endedAt: '2026-11-29T04:59:00.000Z', startedAt: '2026-11-29T04:30:00.000Z' }), { hc, prefs })).toBe('skipped');
});

it('HEALTH-DENIED permission denial, unavailability and a failed write never throw and are retried next time', async () => {
  const prefs = memoryPrefs({ enabled: true });
  expect(await syncFinishedRun(run(), { hc: fakeHc({ permission: vi.fn(async () => 'denied') }), prefs })).toBe('denied');
  expect(await syncFinishedRun(run(), { hc: fakeHc({ availability: vi.fn(async () => ({ available: false, reason: 'android-version' })) }), prefs })).toBe('unavailable');
  expect(await syncFinishedRun(run(), { hc: fakeHc({ write: vi.fn(async () => { throw new Error('FAILED'); }) }), prefs })).toBe('failed');
  expect(prefs.get().written).toEqual([]);
  expect(await syncFinishedRun(run(), { hc: fakeHc(), prefs })).toBe('written');
});

it('HEALTH-BRIDGE reports unavailable on the web, without the plugin and on old Android; never calls native then', async () => {
  const native = { isAvailable: vi.fn(async () => ({ available: true })), checkPermissions: vi.fn(async () => ({ health: 'granted' })), requestPermissions: vi.fn(async () => ({ health: 'denied' })), writeWorkout: vi.fn(async () => ({})), openSettings: vi.fn() };
  const web = createHealthConnect({ platform: () => 'web', hasPlugin: () => true, native });
  expect(await web.availability()).toEqual({ available: false, reason: 'platform' }); expect(await web.permission()).toBe('denied');
  await expect(web.write({})).rejects.toThrow('UNAVAILABLE');
  const noPlugin = createHealthConnect({ platform: () => 'android', hasPlugin: () => false, native });
  expect(await noPlugin.availability()).toEqual({ available: false, reason: 'plugin' }); expect(await noPlugin.request()).toBe('denied');
  expect(native.isAvailable).not.toHaveBeenCalled(); expect(native.writeWorkout).not.toHaveBeenCalled();
  const old = createHealthConnect({ platform: () => 'android', hasPlugin: () => true, native: { ...native, isAvailable: vi.fn(async () => ({ available: false, reason: 'android-version' })) } });
  expect(await old.availability()).toEqual({ available: false, reason: 'android-version' });
  const ok = createHealthConnect({ platform: () => 'android', hasPlugin: () => true, native });
  expect(await ok.permission()).toBe('granted'); expect(await ok.request()).toBe('denied');
  expect(native.requestPermissions).toHaveBeenCalledWith({ permissions: ['health'] });
  const broken = createHealthConnect({ platform: () => 'android', hasPlugin: () => true, native: { ...native, isAvailable: vi.fn(async () => { throw new Error('x'); }), checkPermissions: vi.fn(async () => { throw new Error('x'); }) } });
  expect(await broken.availability()).toEqual({ available: false, reason: 'error' }); expect(await broken.permission()).toBe('denied');
});

it('HEALTH-UI turning it on asks for permission; a denial keeps it off and offers Health Connect settings', async () => {
  const user = userEvent.setup(), prefs = memoryPrefs(), hc = fakeHc({ permission: vi.fn(async () => 'prompt'), request: vi.fn(async () => 'denied') });
  render(<IntegrationsPage hc={hc} prefs={prefs}/>);
  const toggle = await screen.findByRole('switch', { name: 'Write runs to Health Connect' });
  expect(toggle).not.toBeChecked();
  await user.click(toggle);
  expect(hc.request).toHaveBeenCalledOnce();
  expect(await screen.findByText(/Permission was not given/)).toBeTruthy();
  expect(prefs.get().enabled).toBe(false); expect(toggle).not.toBeChecked();
  await user.click(screen.getByRole('button', { name: 'Open Health Connect settings' })); expect(hc.openSettings).toHaveBeenCalled();
  hc.request.mockResolvedValue('granted');
  await user.click(toggle);
  await waitFor(() => expect(prefs.get().enabled).toBe(true)); expect(prefs.get().enabledAt).toBeTruthy();
  expect(screen.getByRole('switch', { name: 'Write runs to Health Connect' })).toBeChecked();
  await user.click(screen.getByRole('switch', { name: 'Write runs to Health Connect' })); expect(prefs.get().enabled).toBe(false);
});

it('HEALTH-UI explains why it is unavailable and disables the switch', async () => {
  render(<IntegrationsPage hc={fakeHc({ availability: vi.fn(async () => ({ available: false, reason: 'android-version' })) })} prefs={memoryPrefs()}/>);
  expect(await screen.findByText('Health Connect sync needs Android 14 or newer.')).toBeTruthy();
  expect(screen.getByRole('switch')).toBeDisabled();
});

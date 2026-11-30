import { Capacitor, registerPlugin } from '@capacitor/core';
import { useSyncExternalStore } from 'react';
import { createLocalStore } from '../platform/local-store.js';

// Google Health Connect: after each finished VALID run, write one running session (start, end, title) and its
// distance. Off by default (Settings > Integrations). The app-owned native plugin "HealthConnect" uses the
// Health Connect API built into Android 14+, so it adds no library; on older Android, in the web preview, or in a
// build without the plugin, everything here reports "unavailable" and the app works as before.
const plugin = registerPlugin('HealthConnect');

export function createHealthConnect({ platform = () => Capacitor.getPlatform(), hasPlugin = () => Capacitor.isPluginAvailable('HealthConnect'), native = plugin } = {}) {
  const usable = () => platform() === 'android' && hasPlugin();
  return {
    // { available, reason: 'platform' | 'plugin' | 'android-version' | 'not-installed' | 'error' | null }
    async availability() {
      if (platform() !== 'android') return { available: false, reason: 'platform' };
      if (!hasPlugin()) return { available: false, reason: 'plugin' };
      try { const r = await native.isAvailable(); return { available: r?.available === true, reason: r?.available ? null : r?.reason || 'not-installed' }; }
      catch { return { available: false, reason: 'error' }; }
    },
    // 'granted' | 'denied' | 'prompt'
    async permission() {
      if (!usable()) return 'denied';
      try { return normal((await native.checkPermissions())?.health); } catch { return 'denied'; }
    },
    async request() {
      if (!usable()) return 'denied';
      try { return normal((await native.requestPermissions({ permissions: ['health'] }))?.health); } catch { return 'denied'; }
    },
    async openSettings() { if (usable()) await native.openSettings(); },
    async write(record) { if (!usable()) throw new Error('UNAVAILABLE'); return native.writeWorkout(record); },
  };
}
const normal = v => (v === 'granted' ? 'granted' : v === 'denied' ? 'denied' : 'prompt');
export const healthConnect = createHealthConnect();

// The opt-in and the ids of runs already written (Health Connect also de-duplicates by clientRecordId).
const ID = /^[0-9a-f-]{36}$/;
const sanitize = v => ({ enabled: v?.enabled === true, enabledAt: v?.enabled === true && typeof v.enabledAt === 'string' && Number.isFinite(Date.parse(v.enabledAt)) ? v.enabledAt : null, written: Array.isArray(v?.written) ? v.written.filter(id => typeof id === 'string' && ID.test(id)).slice(-200) : [] });
export const healthPrefs = createLocalStore({ key: 'tr.health', sanitize });
export const useHealthPrefs = (store = healthPrefs) => useSyncExternalStore(store.subscribe, store.get);

// The Health Connect record for a server run, or null when the run must not be written.
export function workoutRecord(run) {
  if (!run || run.status !== 'VALID' || !ID.test(run.id || '')) return null;
  const start = Date.parse(run.startedAt), end = Date.parse(run.endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || !(run.distanceM > 0) || !(run.durationS > 0)) return null;
  return { clientRecordId: `territory-run:${run.id}`, startTime: new Date(start).toISOString(), endTime: new Date(end).toISOString(),
    distanceM: Math.round(run.distanceM), durationS: Math.round(run.durationS), title: run.title || 'Territory run' };
}
// Writes one finished run if the runner opted in. Never throws; returns what happened.
export async function syncFinishedRun(run, { hc = healthConnect, prefs = healthPrefs } = {}) {
  const p = prefs.get();
  if (!p.enabled) return 'off';
  const record = workoutRecord(run);
  if (!record) return 'skipped';
  if (p.written.includes(run.id)) return 'already';
  // Only runs that end after the runner switched sync on (Settings promises earlier runs are not added).
  if (p.enabledAt && Date.parse(run.endedAt) < Date.parse(p.enabledAt)) return 'skipped';
  if (!(await hc.availability()).available) return 'unavailable';
  if ((await hc.permission()) !== 'granted') return 'denied';
  try { await hc.write(record); } catch { return 'failed'; }
  prefs.update(cur => ({ written: [...cur.written, run.id] }));
  return 'written';
}

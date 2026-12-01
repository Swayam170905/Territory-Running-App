// Device-local recording preferences (not secrets, not synced). Same pattern as platform/theme.js.
// Auto-pause, voice cues and live splits are off until the runner opts in; the screen stays on by default.
export const RUN_PREFS_KEY = 'tr.run.prefs';
export const RUN_PREF_DEFAULTS = Object.freeze({ autoPause: false, audioCues: false, liveSplits: false, keepAwake: true });
const listeners = new Set();
let cache = null;

function sanitize(value) {
  const out = { ...RUN_PREF_DEFAULTS };
  for (const key of Object.keys(RUN_PREF_DEFAULTS)) if (typeof value?.[key] === 'boolean') out[key] = value[key];
  return out;
}
export function readRunPrefs(storage = globalThis.localStorage) {
  try { return sanitize(JSON.parse(storage?.getItem(RUN_PREFS_KEY) || 'null')); } catch { return { ...RUN_PREF_DEFAULTS }; }
}
export function saveRunPrefs(patch, storage = globalThis.localStorage) {
  const next = sanitize({ ...readRunPrefs(storage), ...patch });
  try { storage?.setItem(RUN_PREFS_KEY, JSON.stringify(next)); } catch { /* Kept in memory for this launch. */ }
  cache = next;
  for (const listener of listeners) listener();
  return next;
}
// Stable snapshot object for useSyncExternalStore.
export function getRunPrefs() { return cache ??= readRunPrefs(); }
export function subscribeRunPrefs(listener) { listeners.add(listener); return () => listeners.delete(listener); }
export function resetRunPrefsCache() { cache = null; }

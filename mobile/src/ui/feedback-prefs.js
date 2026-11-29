// Settings > Sounds and haptics. Two per-device switches, both on by default:
// sounds = celebration sounds, haptics = every haptic (haptics.js reads it on each call).
// Also holds the "is a run recording?" probe main.jsx registers, so celebration sounds stay
// silent during a run without the sound code importing the recorder.
export const FEEDBACK_KEY = 'tr.prefs.feedback';
const listeners = new Set();
let runProbe = () => false;

export function readFeedbackPrefs(storage = globalThis.localStorage) {
  try { const v = JSON.parse(storage?.getItem(FEEDBACK_KEY) || 'null'); return { sounds: v?.sounds !== false, haptics: v?.haptics !== false }; }
  catch { return { sounds: true, haptics: true }; }
}
export function writeFeedbackPrefs(patch, storage = globalThis.localStorage) {
  const next = { ...readFeedbackPrefs(storage), ...patch };
  try { storage?.setItem(FEEDBACK_KEY, JSON.stringify(next)); } catch { /* storage blocked: the switch resets next launch */ }
  for (const listener of listeners) listener();
  return next;
}
export function subscribeFeedbackPrefs(listener) { listeners.add(listener); return () => listeners.delete(listener); }
export function setRunActiveProbe(probe) { runProbe = typeof probe === 'function' ? probe : () => false; }
export function isRunActive() { try { return Boolean(runProbe()); } catch { return false; } }

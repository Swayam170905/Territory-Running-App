import { beforeEach, expect, it } from 'vitest';
import { RUN_PREF_DEFAULTS, RUN_PREFS_KEY, readRunPrefs, saveRunPrefs, getRunPrefs, resetRunPrefsCache, subscribeRunPrefs } from './prefs.js';

const memory = () => { const data = new Map(); return { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), data }; };
beforeEach(() => resetRunPrefsCache());

it('RUN-PREF defaults: only keep-screen-on is enabled', () => {
  expect(RUN_PREF_DEFAULTS).toEqual({ autoPause: false, audioCues: false, liveSplits: false, keepAwake: true });
  expect(readRunPrefs(memory())).toEqual(RUN_PREF_DEFAULTS);
});
it('RUN-PREF saves one toggle, keeps the rest, notifies listeners and ignores junk values', () => {
  const storage = memory(), seen = [];
  const stop = subscribeRunPrefs(() => seen.push(1));
  expect(saveRunPrefs({ audioCues: true }, storage)).toEqual({ ...RUN_PREF_DEFAULTS, audioCues: true });
  expect(seen).toHaveLength(1); expect(getRunPrefs().audioCues).toBe(true); stop();
  storage.setItem(RUN_PREFS_KEY, JSON.stringify({ audioCues: 'yes', keepAwake: false, extra: 1 }));
  expect(readRunPrefs(storage)).toEqual({ ...RUN_PREF_DEFAULTS, keepAwake: false });
  storage.setItem(RUN_PREFS_KEY, '{broken');
  expect(readRunPrefs(storage)).toEqual(RUN_PREF_DEFAULTS);
});
it('RUN-PREF still works when storage throws', () => {
  const broken = { getItem() { throw Error('no'); }, setItem() { throw Error('no'); } };
  expect(readRunPrefs(broken)).toEqual(RUN_PREF_DEFAULTS);
  expect(saveRunPrefs({ keepAwake: false }, broken).keepAwake).toBe(false);
});

import { addLap, advance, emptyLive, resetFor } from './live.js';

// One shared live-run store so splits survive navigating between tabs. Persisted per run
// (small JSON) so an app restart during a run keeps the splits already completed.
const KEY = 'tr.run.live';
export function createLiveStore({ storage = globalThis.localStorage } = {}) {
  let state = emptyLive();
  const listeners = new Set();
  const emit = () => { for (const listener of listeners) listener(); };
  const save = () => { try { storage?.setItem(KEY, JSON.stringify(state)); } catch { /* Optional. */ } };
  function restore(runId, units) {
    try {
      const saved = JSON.parse(storage?.getItem(KEY) || 'null');
      if (saved?.runId === runId && saved.units === units && Array.isArray(saved.splits) && Array.isArray(saved.laps)) return { ...emptyLive(), ...saved };
    } catch { /* Start fresh. */ }
    return null;
  }
  return {
    getSnapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    // Feed one recorder sample; returns the splits completed by it (empty for a silent backfill).
    sample({ runId, units, distanceM, elapsedMs }) {
      if (!runId) return [];
      if (state.runId !== runId || state.units !== units) { state = restore(runId, units) || resetFor(state, runId, units); }
      const backfill = state.lastDistanceM === 0; // first sample of a tracker: splits are rebuilt silently, never announced
      const result = advance(state, { distanceM, elapsedMs });
      if (result.state === state) return [];
      state = result.state; if (result.crossed.length) save(); emit(); return backfill ? [] : result.crossed;
    },
    lap() { const next = addLap(state); if (next === state) return false; state = next; save(); emit(); return true; },
    clear() { if (state.runId === null) return; state = emptyLive(); try { storage?.removeItem(KEY); } catch { /* Optional. */ } emit(); },
  };
}
export const liveStore = createLiveStore();

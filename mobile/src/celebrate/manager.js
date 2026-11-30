// Celebration queue. A moment is requested with a stable key (one run, one season); each key shows at most once
// on this phone (seen keys live in localStorage), one moment at a time, in request order. Tiny on purpose: it is
// imported by the run summary and the host, while the takeover itself and the sound engine are a lazy chunk.
export const SEEN_KEY = 'tr.celebrations.seen';
const MAX_SEEN = 200;

export function createCelebrationManager({ storage = globalThis.localStorage } = {}) {
  let state = { current: null, queue: [] };
  const listeners = new Set();
  const emit = () => { for (const listener of listeners) listener(); };
  const seen = () => { try { const v = JSON.parse(storage?.getItem(SEEN_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const markSeen = key => { try { storage?.setItem(SEEN_KEY, JSON.stringify([...seen().filter(k => k !== key), key].slice(-MAX_SEEN))); } catch { /* storage blocked: may show again */ } };
  return {
    getSnapshot: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    hasSeen: key => seen().includes(key),
    // Returns true when the moment was queued. Marked seen at once, so a crash mid-moment never replays it.
    request(event) {
      if (!event?.kind || !event.key) return false;
      if (seen().includes(event.key) || state.current?.key === event.key || state.queue.some(e => e.key === event.key)) return false;
      markSeen(event.key);
      state = state.current ? { ...state, queue: [...state.queue, event] } : { ...state, current: event };
      emit();
      return true;
    },
    // Closes the moment on screen (only if it is still the one with this key) and shows the next one.
    dismiss(key) {
      if (!state.current || (key !== undefined && state.current.key !== key)) return false;
      const [next = null, ...rest] = state.queue;
      state = { current: next, queue: rest };
      emit();
      return true;
    },
    clear() { state = { current: null, queue: [] }; emit(); },
  };
}
export const celebrations = createCelebrationManager();

// Hex capture: only a validated run that claimed at least one hex. Zero hexes keeps the normal summary.
export function hexCaptureEvent(runId, result) {
  const claimed = result?.claim?.claimed;
  if (!runId || result?.status !== 'VALID' || !(Number.isInteger(claimed) && claimed > 0)) return null;
  return { kind: 'hexes', key: `hexes:${runId}`, runId, claimed };
}

// Personal best: a record this run beat. "first" records (first run of that length) are not bests.
const PB_ORDER = ['fastest10k', 'fastest5k', 'fastest1k', 'longest', 'mostCells'];
export function personalBestEvent(runId, records) {
  const bests = (Array.isArray(records) ? records : []).filter(r => r && !r.first && PB_ORDER.includes(r.kind))
    .sort((a, b) => PB_ORDER.indexOf(a.kind) - PB_ORDER.indexOf(b.kind));
  if (!runId || !bests.length) return null;
  return { kind: 'pb', key: `pb:${runId}`, runId, records: bests };
}

// Season end: the newest SEASON_ENDED notification that points at a season.
export function seasonEndEvent(notifications) {
  const n = (Array.isArray(notifications) ? notifications : []).find(x => x?.type === 'SEASON_ENDED' && x.target?.kind === 'season' && x.target.id);
  return n ? { kind: 'season', key: `season:${n.target.id}`, seasonId: n.target.id } : null;
}

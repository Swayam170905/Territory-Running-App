// Live overtake banner for the Run screen. While a run records, poll GET /api/territory/live-losses every
// INTERVAL_MS (only when online and signed in). New losses accumulate and surface as one banner at most every
// BANNER_GAP_MS, so a burst of captures is one message. Offline or failed polls change nothing and are retried
// on the next tick. The server only returns counts, a region name and one of the lost cells (the runner's own
// former hex, for the overtake mini-map), never who captured them.
export const INTERVAL_MS = 30000, BANNER_GAP_MS = 60000;
const KEY = 'tr.run.liveLoss';
const fresh = (runId, since) => ({ runId, since, pending: 0, region: null, cell: null, banner: null, lastBannerAt: 0 });

export function createLiveLossWatcher({ storage = globalThis.localStorage, now = () => Date.now() } = {}) {
  let state = fresh(null, null);
  const listeners = new Set();
  const emit = () => { for (const l of listeners) l(); };
  const save = () => { try { storage?.setItem(KEY, JSON.stringify({ runId: state.runId, since: state.since, pending: state.pending, region: state.region, cell: state.cell, lastBannerAt: state.lastBannerAt })); } catch { /* Optional. */ } };
  function restore(runId) {
    try { const s = JSON.parse(storage?.getItem(KEY) || 'null'); if (s?.runId === runId && typeof s.since === 'string') return { ...fresh(runId, s.since), pending: Number(s.pending) || 0, region: s.region ?? null, cell: typeof s.cell === 'string' ? s.cell : null, lastBannerAt: Number(s.lastBannerAt) || 0 }; } catch { /* Start fresh. */ }
    return null;
  }
  function promote() {
    if (state.pending > 0 && now() - state.lastBannerAt >= BANNER_GAP_MS) {
      state = { ...state, banner: { count: state.pending, region: state.region, cell: state.cell, at: now() }, pending: 0, cell: null, lastBannerAt: now() };
      return true;
    }
    return false;
  }
  return {
    getSnapshot: () => state,
    subscribe(l) { listeners.add(l); return () => listeners.delete(l); },
    // since: ISO time the run's watch begins (server clock).
    start(runId, since) {
      if (!runId || state.runId === runId) return;
      state = restore(runId) || fresh(runId, since);
      save(); emit();
    },
    // Applies one server reply. Returns true when a new banner appeared.
    apply(reply) {
      if (!state.runId || !reply || typeof reply.lost !== 'number') return false;
      if (reply.latestAt) state = { ...state, since: new Date(reply.latestAt).toISOString() };
      if (!reply.muted && reply.lost > 0) state = { ...state, pending: state.pending + reply.lost, region: reply.region ?? state.region, cell: typeof reply.cell === 'string' ? reply.cell : state.cell };
      const shown = promote();
      save(); emit();
      return shown;
    },
    // One poll. request is api.request; online reports navigator.onLine. Never throws.
    async poll({ request, online = () => globalThis.navigator?.onLine !== false }) {
      if (!state.runId) return 'idle';
      if (!online()) return 'offline';
      const runId = state.runId;
      try {
        const reply = await request(`/api/territory/live-losses?since=${encodeURIComponent(state.since)}`);
        if (state.runId !== runId) return 'stale';
        return this.apply(reply) ? 'banner' : 'ok';
      } catch { return 'error'; }
    },
    dismiss() { if (state.banner) { state = { ...state, banner: null }; emit(); } },
    stop() { if (state.runId === null) return; state = fresh(null, null); try { storage?.removeItem(KEY); } catch { /* Optional. */ } emit(); },
  };
}
export const liveLossWatcher = createLiveLossWatcher();
export const lossText = b => `${b.count} ${b.count === 1 ? 'hex' : 'hexes'} just lost ${b.region ? `in ${b.region}` : 'near you'}`;

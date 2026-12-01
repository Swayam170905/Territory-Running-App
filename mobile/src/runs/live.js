import { METRES_PER_MILE } from './format.js';

// Live splits and laps. Purely derived from the recorder's (distance, active time)
// samples: nothing here writes to the native run, so recorded points, pause/finish and
// uploads are unaffected. Active time excludes paused time, so splits do too.
const unitMetres = units => units === 'mi' ? METRES_PER_MILE : 1000;
export const emptyLive = () => ({ runId: null, units: 'km', lastDistanceM: 0, lastElapsedMs: 0, splitStartMs: 0, splits: [], laps: [], lapStartM: 0, lapStartMs: 0 });

export function resetFor(state, runId, units) { return runId === state.runId && units === state.units ? state : { ...emptyLive(), runId, units }; }

// Returns { state, crossed } where crossed lists the whole-unit splits completed by this sample.
export function advance(state, { distanceM, elapsedMs }) {
  if (!Number.isFinite(distanceM) || !Number.isFinite(elapsedMs) || distanceM < state.lastDistanceM || elapsedMs < state.lastElapsedMs) return { state, crossed: [] };
  const unit = unitMetres(state.units), crossed = [];
  let splitStartMs = state.splitStartMs, index = state.splits.length;
  while ((index + 1) * unit <= distanceM) {
    const boundary = (index + 1) * unit, span = distanceM - state.lastDistanceM;
    const at = span > 0 ? state.lastElapsedMs + (boundary - state.lastDistanceM) / span * (elapsedMs - state.lastElapsedMs) : elapsedMs;
    crossed.push({ index: index + 1, durationMs: Math.round(at - splitStartMs), totalMs: Math.round(at) });
    splitStartMs = at; index++;
  }
  return { state: { ...state, lastDistanceM: distanceM, lastElapsedMs: elapsedMs, splitStartMs, splits: crossed.length ? [...state.splits, ...crossed] : state.splits }, crossed };
}

export function addLap(state) {
  if (!(state.lastElapsedMs > state.lapStartMs)) return state;
  const lap = { index: state.laps.length + 1, distanceM: Math.max(0, state.lastDistanceM - state.lapStartM), durationMs: state.lastElapsedMs - state.lapStartMs, totalMs: state.lastElapsedMs };
  return { ...state, laps: [...state.laps, lap], lapStartM: state.lastDistanceM, lapStartMs: state.lastElapsedMs };
}

// Seconds per unit for a split or lap; null when there is no distance.
export const paceSeconds = (durationMs, distanceM, units) => distanceM > 0 && durationMs > 0 ? Math.round(durationMs / 1000 * unitMetres(units) / distanceM) : null;
export const splitPace = (split, units) => paceSeconds(split.durationMs, unitMetres(units), units);

const spokenDuration = seconds => {
  const s = Math.max(0, Math.round(seconds)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = s % 60, part = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  return [h && part(h, 'hour'), (m || h) && part(m, 'minute'), part(r, 'second')].filter(Boolean).join(' ');
};
export function cueText(split, units = 'km') {
  const word = units === 'mi' ? 'mile' : 'kilometre', pace = splitPace(split, units);
  return `${split.index} ${word}${split.index === 1 ? '' : 's'}. Time ${spokenDuration(split.totalMs / 1000)}.${pace ? ` Pace ${spokenDuration(pace)} per ${word}.` : ''}`;
}

export function speak(text, synth = globalThis.speechSynthesis, Utterance = globalThis.SpeechSynthesisUtterance) {
  if (!synth || !Utterance) return false;
  try { synth.cancel(); synth.speak(new Utterance(text)); return true; } catch { return false; }
}
export const voiceAvailable = (synth = globalThis.speechSynthesis, Utterance = globalThis.SpeechSynthesisUtterance) => Boolean(synth && Utterance);

// Screen Wake Lock (no native plugin). Released automatically by the OS when the page is hidden,
// so it is requested again when the app becomes visible. Failure is silent: it never affects recording.
export function createWakeLock({ nav = globalThis.navigator, doc = globalThis.document } = {}) {
  let sentinel = null, wanted = false;
  async function request() {
    if (!wanted || sentinel || !nav?.wakeLock?.request || doc?.visibilityState === 'hidden') return;
    try {
      const lock = await nav.wakeLock.request('screen');
      if (!wanted) { lock.release?.().catch?.(() => {}); return; }
      sentinel = lock; lock.addEventListener?.('release', () => { if (sentinel === lock) sentinel = null; });
    } catch { /* Denied (battery saver) or unsupported. */ }
  }
  const onVisible = () => { if (doc?.visibilityState === 'visible') request(); };
  return {
    supported: Boolean(nav?.wakeLock?.request),
    acquire() { if (wanted) return; wanted = true; doc?.addEventListener?.('visibilitychange', onVisible); return request(); },
    release() { wanted = false; doc?.removeEventListener?.('visibilitychange', onVisible); const lock = sentinel; sentinel = null; try { lock?.release?.()?.catch?.(() => {}); } catch { /* Already released. */ } },
  };
}

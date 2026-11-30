// Live pace target. Pace is measured over the last WINDOW_MS of active (unpaused) time, so a pause or a stop at a
// crossing never counts. Cues: at most one "too fast" and one "too slow" per REPEAT_MS each, none in the first
// WARMUP_MS, and none while the window covers too little distance to trust the GPS.
export const PACE_MIN = 120, PACE_MAX = 1200;
const WINDOW_MS = 60000, WARMUP_MS = 60000, REPEAT_MS = 60000, MIN_WINDOW_M = 40;

// "5:30" -> 330 seconds per km; null when invalid or outside 2:00-20:00.
export function parsePace(text) {
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(String(text ?? ''));
  if (!m || Number(m[2]) > 59) return null;
  const s = Number(m[1]) * 60 + Number(m[2]);
  return s >= PACE_MIN && s <= PACE_MAX ? s : null;
}
export const formatPace = s => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
export function validPaceTarget(t) {
  return Boolean(t) && Number.isInteger(t.minSecPerKm) && Number.isInteger(t.maxSecPerKm) && t.minSecPerKm >= PACE_MIN &&
    t.maxSecPerKm <= PACE_MAX && t.minSecPerKm < t.maxSecPerKm;
}
// Both fields as typed -> { target } or { error } (the faster pace is the smaller number).
export function paceTargetFrom(fastText, slowText) {
  const fast = parsePace(fastText), slow = parsePace(slowText);
  if (fast === null || slow === null) return { error: 'Use minutes and seconds per km between 2:00 and 20:00, like 5:30.' };
  if (fast >= slow) return { error: 'The fastest pace must be quicker (a smaller time) than the slowest.' };
  return { target: { minSecPerKm: fast, maxSecPerKm: slow } };
}
const spoken = s => { const m = Math.floor(s / 60), r = Math.round(s) % 60; return `${m} ${m === 1 ? 'minute' : 'minutes'}${r ? ` ${r}` : ''}`; };
export const paceCueText = (direction, t) => `${direction === 'fast' ? 'Too fast' : 'Too slow'}. Target ${spoken(t.minSecPerKm)} to ${spoken(t.maxSecPerKm)} per kilometre.`;

export function createPaceCoach(target, { windowMs = WINDOW_MS, warmupMs = WARMUP_MS, repeatMs = REPEAT_MS, minWindowM = MIN_WINDOW_M } = {}) {
  let samples = [];
  const last = { fast: -Infinity, slow: -Infinity };
  return {
    // One recorder sample while ACTIVE. `now` is wall-clock ms for the per-direction repeat limit.
    sample({ distanceM, elapsedMs }, now = Date.now()) {
      if (!validPaceTarget(target) || !Number.isFinite(distanceM) || !Number.isFinite(elapsedMs)) return null;
      const prev = samples.at(-1);
      if (prev && (elapsedMs < prev.elapsedMs || distanceM < prev.distanceM)) samples = [];
      samples.push({ distanceM, elapsedMs });
      while (samples.length > 2 && elapsedMs - samples[1].elapsedMs >= windowMs) samples.shift();
      const first = samples[0], spanMs = elapsedMs - first.elapsedMs, spanM = distanceM - first.distanceM;
      if (elapsedMs < warmupMs || spanMs < windowMs * 0.75 || spanM < minWindowM) return null;
      const pace = spanMs / 1000 / (spanM / 1000);
      const direction = pace < target.minSecPerKm ? 'fast' : pace > target.maxSecPerKm ? 'slow' : null;
      if (!direction || now - last[direction] < repeatMs) return null;
      last[direction] = now;
      return direction;
    },
    reset() { samples = []; last.fast = last.slow = -Infinity; },
  };
}

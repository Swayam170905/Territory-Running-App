// Interval workout templates (device-local, no schema). A template is warm-up?, `repeats` x (work, recovery?),
// cool-down?. Each step is time-based (seconds) or distance-based (metres).
export const LIMITS = Object.freeze({
  name: 40, repeats: [1, 30], maxTemplates: 20, maxTotalS: 4 * 3600, maxTotalM: 60000,
  work: { time: [10, 3600], distance: [50, 20000] }, recovery: { time: [10, 1800], distance: [50, 5000] },
  warmup: { time: [60, 3600], distance: [100, 10000] }, cooldown: { time: [60, 3600], distance: [100, 10000] },
});
const KINDS = ['time', 'distance'];

// "1:30" or "90" -> 90 seconds; "1:02:00" -> 3720. null when not a duration.
export function parseDuration(text) {
  const parts = String(text ?? '').trim().split(':');
  if (!parts.length || parts.length > 3 || parts.some(p => !/^\d{1,4}$/.test(p))) return null;
  if (parts.length > 1 && parts.slice(1).some(p => p.length !== 2 || Number(p) > 59)) return null;
  return parts.reduce((total, p) => total * 60 + Number(p), 0);
}
export function formatDuration(s) {
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = s % 60, pad = n => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}
export const formatDistance = m => (m >= 1000 ? `${Number((m / 1000).toFixed(2))} km` : `${m} m`);
export const formatStep = step => (step.kind === 'time' ? formatDuration(step.value) : formatDistance(step.value));

// Parses the builder's text value for one step kind.
export function parseStepValue(kind, text) {
  if (kind === 'time') return parseDuration(text);
  const t = String(text ?? '').trim().toLowerCase(), km = /^(\d+(?:\.\d+)?)\s*km$/.exec(t), m = /^(\d+)\s*m?$/.exec(t);
  return km ? Math.round(Number(km[1]) * 1000) : m ? Number(m[1]) : null;
}
const rangeText = (kind, [lo, hi]) => (kind === 'time' ? `${formatDuration(lo)} to ${formatDuration(hi)}` : `${formatDistance(lo)} to ${formatDistance(hi)}`);

function checkStep(role, step, required, errors) {
  if (!step) { if (required) errors[role] = 'Set how long each interval lasts.'; return null; }
  if (!KINDS.includes(step.kind)) { errors[role] = 'Choose time or distance.'; return null; }
  const [lo, hi] = LIMITS[role][step.kind];
  if (!Number.isInteger(step.value) || step.value < lo || step.value > hi) { errors[role] = `Use ${rangeText(step.kind, [lo, hi])}.`; return null; }
  return { kind: step.kind, value: step.value };
}
// Returns { value } (a clean template) or { errors: { field: message } }.
export function validateTemplate(input) {
  const errors = {}, name = String(input?.name ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (!name) errors.name = 'Give this workout a name.';
  else if ([...name].length > LIMITS.name) errors.name = `Use ${LIMITS.name} characters or fewer.`;
  else if ([...name].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) errors.name = 'Remove special characters from the name.';
  const repeats = input?.repeats;
  if (!Number.isInteger(repeats) || repeats < LIMITS.repeats[0] || repeats > LIMITS.repeats[1]) errors.repeats = 'Repeat 1 to 30 times.';
  const work = checkStep('work', input?.work, true, errors), recovery = checkStep('recovery', input?.recovery, false, errors);
  const warmup = checkStep('warmup', input?.warmup, false, errors), cooldown = checkStep('cooldown', input?.cooldown, false, errors);
  if (!Object.keys(errors).length) {
    const steps = expandSteps({ warmup, work, recovery, cooldown, repeats });
    const time = steps.filter(s => s.kind === 'time').reduce((t, s) => t + s.value, 0), dist = steps.filter(s => s.kind === 'distance').reduce((t, s) => t + s.value, 0);
    if (time > LIMITS.maxTotalS || dist > LIMITS.maxTotalM) errors.repeats = 'This workout is too long. Use fewer repeats or shorter steps.';
  }
  if (Object.keys(errors).length) return { errors };
  const id = typeof input.id === 'string' && /^[a-z0-9-]{8,40}$/.test(input.id) ? input.id : null;
  return { value: { id, name, repeats, work, recovery, warmup, cooldown } };
}
// The ordered steps the runner follows. Recovery is skipped after the last repeat.
export function expandSteps(t) {
  const steps = [];
  if (t.warmup) steps.push({ type: 'warmup', ...t.warmup });
  for (let rep = 1; rep <= t.repeats; rep++) {
    steps.push({ type: 'work', rep, of: t.repeats, ...t.work });
    if (t.recovery && rep < t.repeats) steps.push({ type: 'recovery', rep, of: t.repeats, ...t.recovery });
  }
  if (t.cooldown) steps.push({ type: 'cooldown', ...t.cooldown });
  return steps;
}
export function summary(t) {
  const core = `${t.repeats} × ${formatStep(t.work)}${t.recovery ? ` / ${formatStep(t.recovery)} recovery` : ''}`;
  return [t.warmup && `${formatStep(t.warmup)} warm-up`, core, t.cooldown && `${formatStep(t.cooldown)} cool-down`].filter(Boolean).join(' · ');
}
export const stepLabel = s => (s.type === 'work' ? `Interval ${s.rep} of ${s.of}` : s.type === 'recovery' ? 'Recovery' : s.type === 'warmup' ? 'Warm-up' : 'Cool-down');
const spokenStep = s => {
  if (s.kind === 'distance') return s.value >= 1000 ? `${+(s.value / 1000).toFixed(2)} kilometres` : `${s.value} metres`;
  const m = Math.floor(s.value / 60), r = s.value % 60, part = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  return [m && part(m, 'minute'), r && part(r, 'second')].filter(Boolean).join(' ');
};
// Voice cue spoken when a step starts.
export function stepCue(s) {
  if (s.type === 'work') return `Interval ${s.rep} of ${s.of}. Run ${spokenStep(s)}.`;
  if (s.type === 'recovery') return `Recovery. Easy for ${spokenStep(s)}.`;
  if (s.type === 'warmup') return `Warm-up. ${spokenStep(s)} easy.`;
  return `Cool-down. ${spokenStep(s)} easy.`;
}
export const FINISHED_CUE = 'Workout complete. Keep running or finish when you are ready.';

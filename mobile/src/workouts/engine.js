// Follows an expanded step list from the recorder's (distance, active time) samples. Active time excludes paused
// time and distance does not grow while paused, so a pause freezes the current step and Resume continues it.
// Pure and serialisable: the tracker is persisted per run so an app restart keeps the current step.
export const startTracker = () => ({ index: 0, startM: 0, startMs: 0, done: false });

// Returns { tracker, entered: [step indexes started by this sample], finished: boolean (just completed) }.
export function advanceTracker(steps, tracker, { distanceM, elapsedMs }) {
  if (!steps.length || tracker.done || !Number.isFinite(distanceM) || !Number.isFinite(elapsedMs)) return { tracker, entered: [], finished: false };
  let { index, startM, startMs } = tracker;
  const entered = [];
  for (let guard = 0; guard < steps.length; guard++) {
    const step = steps[index];
    const over = step.kind === 'time' ? elapsedMs - startMs >= step.value * 1000 : distanceM - startM >= step.value;
    if (!over) break;
    // Time steps end exactly on their boundary; distance steps at the boundary distance.
    if (step.kind === 'time') { startMs += step.value * 1000; startM = distanceM; } else { startM += step.value; startMs = elapsedMs; }
    index += 1;
    if (index >= steps.length) return { tracker: { index: steps.length, startM, startMs, done: true }, entered, finished: true };
    entered.push(index);
  }
  return entered.length ? { tracker: { index, startM, startMs, done: false }, entered, finished: false } : { tracker, entered, finished: false };
}
// What the Run screen shows for the current step.
export function trackerProgress(steps, tracker, { distanceM, elapsedMs }) {
  if (tracker.done || !steps.length) return { done: true, step: null, remaining: 0, fraction: 1, next: null };
  const step = steps[tracker.index];
  const used = step.kind === 'time' ? (elapsedMs - tracker.startMs) / 1000 : distanceM - tracker.startM;
  const remaining = Math.max(0, Math.ceil(step.value - Math.max(0, used)));
  return { done: false, step, remaining, fraction: Math.min(1, Math.max(0, used / step.value)), next: steps[tracker.index + 1] || null, position: tracker.index + 1, total: steps.length };
}

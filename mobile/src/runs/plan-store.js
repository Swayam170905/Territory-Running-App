import { createLocalStore } from '../platform/local-store.js';
import { validPaceTarget } from './pace.js';
import { expandSteps } from '../workouts/model.js';
import { advanceTracker, startTracker } from '../workouts/engine.js';

// The plan bound to the run being recorded: a copy of the pace target, workout steps and route chosen at start,
// plus the workout tracker. Persisted per run id so an app restart mid-run keeps the current step and ghost route.
const empty = () => ({ runId: null, paceTarget: null, workout: null, route: null });
function sanitize(v) {
  if (!v || typeof v.runId !== 'string') return empty();
  const workout = v.workout && Array.isArray(v.workout.steps) && v.workout.tracker ? v.workout : null;
  const route = v.route && Array.isArray(v.route.cells) ? v.route : null;
  return { runId: v.runId, paceTarget: validPaceTarget(v.paceTarget) ? v.paceTarget : null, workout, route };
}
export function createPlanStore(options = {}) {
  const store = createLocalStore({ key: 'tr.run.plan', sanitize, ...options });
  return {
    subscribe: store.subscribe, getSnapshot: store.get,
    // Binds once per run. setup: { paceTarget, workout (template), route }.
    bind(runId, { paceTarget = null, workout = null, route = null } = {}) {
      if (!runId || store.get().runId === runId) return false;
      store.save({
        runId, paceTarget,
        workout: workout ? { id: workout.id, name: workout.name, steps: expandSteps(workout), tracker: startTracker(), started: false } : null,
        route: route ? { id: route.id, name: route.name, cells: route.cells, waypoints: route.waypoints, distanceM: route.distanceM } : null,
      });
      return true;
    },
    // Feeds one ACTIVE sample to the workout. Returns { entered: steps[], finished }.
    advance(runId, sample) {
      const plan = store.get();
      if (plan.runId !== runId || !plan.workout) return { entered: [], finished: false };
      const result = advanceTracker(plan.workout.steps, plan.workout.tracker, sample);
      // The first step is announced on the first active sample, so the runner hears "Warm-up…" or "Interval 1…".
      const entered = plan.workout.started ? result.entered : [0, ...result.entered];
      if (result.tracker !== plan.workout.tracker || !plan.workout.started) store.save({ ...plan, workout: { ...plan.workout, tracker: result.tracker, started: true } });
      return { entered: entered.map(i => plan.workout.steps[i]), finished: result.finished };
    },
    clear() { if (store.get().runId !== null) store.clear(); },
  };
}
export const planStore = createPlanStore();

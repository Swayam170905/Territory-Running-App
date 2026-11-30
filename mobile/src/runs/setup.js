import { useSyncExternalStore } from 'react';
import { createLocalStore } from '../platform/local-store.js';
import { validPaceTarget } from './pace.js';

// Choices for the NEXT run, made on the Run start sheet: pace target, interval workout and planned route.
// Device-local. When a run starts they are copied onto that run (plan-store.js), so later edits never change it.
export const SETUP_DEFAULTS = Object.freeze({ paceTarget: null, workoutId: null, routeId: null });
const ID = /^[a-z0-9-]{3,48}$/;
function sanitize(v) {
  return {
    paceTarget: validPaceTarget(v?.paceTarget) ? { minSecPerKm: v.paceTarget.minSecPerKm, maxSecPerKm: v.paceTarget.maxSecPerKm } : null,
    workoutId: typeof v?.workoutId === 'string' && ID.test(v.workoutId) ? v.workoutId : null,
    routeId: typeof v?.routeId === 'string' && ID.test(v.routeId) ? v.routeId : null,
  };
}
export const runSetup = createLocalStore({ key: 'tr.run.setup', sanitize });
export const useRunSetup = (store = runSetup) => useSyncExternalStore(store.subscribe, store.get);

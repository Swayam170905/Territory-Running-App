import { lazy, Suspense, useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import { AuthContext } from '../auth/context.jsx';
import { useRecorder } from './context.jsx';
import { getRunPrefs, subscribeRunPrefs } from './prefs.js';
import { liveStore } from './live-store.js';
import { createWakeLock, cueText, speak, splitPace, paceSeconds } from './live.js';
import { distanceLabel, timeLabel } from './format.js';
import { runSetup } from './setup.js';
import { planStore } from './plan-store.js';
import { createPaceCoach, formatPace, paceCueText } from './pace.js';
import { liveLossWatcher, lossText, INTERVAL_MS } from './live-loss.js';
import { findWorkout } from '../workouts/store.js';
import { findRoute } from '../routes/store.js';
const OvertakePulse = lazy(() => import('../celebrate/pulse.jsx'));
import { FINISHED_CUE, formatDistance, formatDuration, stepCue, stepLabel } from '../workouts/model.js';
import { trackerProgress } from '../workouts/engine.js';
import { syncFinishedRun } from '../health/health-connect.js';
import { Banner, Button, ListRow, Section } from '../ui/index.jsx';

export const useRunPrefs = () => useSyncExternalStore(subscribeRunPrefs, getRunPrefs);
const useLive = (store = liveStore) => useSyncExternalStore(store.subscribe, store.getSnapshot);
export const usePlan = (store = planStore) => useSyncExternalStore(store.subscribe, store.getSnapshot);
const noAuth = { subscribe: () => () => {}, getSnapshot: () => null };

// Headless. Mounted once above the router so cues, splits, workout steps, the pace target, live overtake polling
// and the wake lock keep working on any tab. Everything here only observes recorder state: it never calls the
// recorder, so it cannot change, delay or lose recorded points, and it never touches Finish or uploads.
export function RunLiveEffects({ store = liveStore, plans = planStore, losses = liveLossWatcher, setup = runSetup, health = syncFinishedRun, now = () => Date.now() }) {
  const { state } = useRecorder(), prefs = useRunPrefs();
  const auth = useContext(AuthContext), session = useSyncExternalStore((auth || noAuth).subscribe, (auth || noAuth).getSnapshot);
  const userId = session?.user?.id || null, signedIn = session?.status === 'authenticated';
  const active = state.state === 'ACTIVE' || state.state === 'PAUSED';
  const { runId, units, distanceM, elapsedMs } = state;
  useEffect(() => {
    if (!active || !prefs.keepAwake) return undefined;
    const lock = createWakeLock(); lock.acquire();
    return () => lock.release();
  }, [active, prefs.keepAwake]);

  // Bind the start sheet's choices to this run once; clear everything when no run is recording.
  useEffect(() => {
    // Until the encrypted run journal has loaded (available === false) the recorder looks idle: keep the saved plan.
    if (!active || !runId) { if (state.available !== false) { plans.clear(); losses.stop(); } return; }
    try {
      const chosen = setup.get();
      plans.bind(runId, { paceTarget: chosen.paceTarget, workout: findWorkout(chosen.workoutId), route: findRoute(userId, chosen.routeId) });
    } catch { /* The plan is optional; recording is unaffected. */ }
  }, [active, runId, userId, plans, losses, setup, state.available]);

  const coach = useRef({ runId: null, coach: null });
  const tracking = active && (prefs.audioCues || prefs.liveSplits);
  useEffect(() => {
    if (!active) { store.clear(); return; }
    const voice = [];
    try {
      const plan = plans.getSnapshot();
      if (state.state === 'ACTIVE' && plan.runId === runId) {
        // Workout steps: the step that starts is always announced (that is the point of choosing a workout).
        const { entered, finished } = plans.advance(runId, { distanceM, elapsedMs });
        if (entered.length) voice.push(stepCue(entered.at(-1)));
        else if (finished) voice.push(FINISHED_CUE);
        if (plan.paceTarget) {
          if (coach.current.runId !== runId) coach.current = { runId, coach: createPaceCoach(plan.paceTarget) };
          const direction = coach.current.coach.sample({ distanceM, elapsedMs }, now());
          if (direction && !voice.length) voice.push(paceCueText(direction, plan.paceTarget));
        }
      }
      if (tracking) {
        const crossed = store.sample({ runId, units: units || 'km', distanceM, elapsedMs });
        // Announce only the latest split, and not while paused, so a late sample never replays old km.
        if (prefs.audioCues && crossed.length && state.state === 'ACTIVE') voice.push(cueText(crossed.at(-1), units || 'km'));
      }
    } catch { /* Cues, splits and workouts are optional; recording is unaffected. */ }
    if (voice.length) speak(voice.join(' '));
  }, [active, tracking, runId, units, distanceM, elapsedMs, prefs.audioCues, state.state, store, plans, now]);

  // Live overtake banner: poll while recording, online and signed in.
  useEffect(() => {
    if (!active || !runId || !signedIn || !auth?.api) return undefined;
    losses.start(runId, (auth.api.serverNow?.() || new Date()).toISOString());
    const tick = () => { losses.poll({ request: auth.api.request.bind(auth.api) }); };
    tick();
    const timer = setInterval(tick, INTERVAL_MS);
    return () => clearInterval(timer);
  }, [active, runId, signedIn, auth, losses]);

  // Health Connect: write each finished VALID run once, if the runner switched it on.
  const finished = state.lastFinished?.run, synced = useRef(null);
  useEffect(() => {
    if (!finished?.id || synced.current === finished.id) return;
    synced.current = finished.id;
    Promise.resolve().then(() => health(finished)).catch(() => {});
  }, [finished, health]);
  return null;
}

export function LapButton({ store = liveStore }) {
  const prefs = useRunPrefs();
  if (!prefs.liveSplits) return null;
  return <Button variant="secondary" block onClick={() => store.lap()}>Lap</Button>;
}

export function LivePanel({ units = 'km', store = liveStore }) {
  const prefs = useRunPrefs(), live = useLive(store);
  if (!prefs.liveSplits) return null;
  const label = units === 'mi' ? 'mi' : 'km';
  if (!live.splits.length && !live.laps.length) return <p className="small" role="status">Splits appear after your first {label}. Tap Lap to mark a lap.</p>;
  return <>
    {live.splits.length > 0 && <Section title={`Splits (${label})`}>{[...live.splits].reverse().map(split => <ListRow key={split.index} label={`${label} ${split.index}`} value={`${timeLabel((splitPace(split, units) || 0))} /${label}`} chevron={false}/>)}</Section>}
    {live.laps.length > 0 && <Section title="Laps">{[...live.laps].reverse().map(lap => {
      const pace = paceSeconds(lap.durationMs, lap.distanceM, units);
      return <ListRow key={lap.index} label={`Lap ${lap.index}`} subtitle={`${distanceLabel(lap.distanceM, units)} · ${timeLabel(lap.durationMs / 1000)}`} value={pace ? `${timeLabel(pace)} /${label}` : '—'} chevron={false}/>;
    })}</Section>}
  </>;
}

// Current interval step, what is left of it and what comes next. Follows the recorder, so it freezes while paused.
export function WorkoutPanel({ plans = planStore }) {
  const { state } = useRecorder(), plan = usePlan(plans);
  if (!plan.workout || plan.runId !== state.runId) return null;
  const p = trackerProgress(plan.workout.steps, plan.workout.tracker, { distanceM: state.distanceM || 0, elapsedMs: state.elapsedMs || 0 });
  const left = s => (s.kind === 'time' ? formatDuration(p.remaining) : formatDistance(p.remaining));
  return <section className="workout-live" aria-label={`Workout: ${plan.workout.name}`}>
    {p.done ? <p className="workout-live-step" role="status">Workout complete</p> : <>
      <p className="workout-live-step" role="status"><span>{stepLabel(p.step)}</span><b className="tabular">{left(p.step)}</b></p>
      <div className="workout-live-bar" aria-hidden="true"><span style={{ transform: `scaleX(${p.fraction})` }}/></div>
      <p className="small">Step {p.position} of {p.total}{p.next ? ` · Next: ${stepLabel(p.next)}` : ' · Last step'}{state.state === 'PAUSED' ? ' · Paused' : ''}</p>
    </>}
  </section>;
}

export function PaceTargetChip({ plans = planStore }) {
  const { state } = useRecorder(), plan = usePlan(plans);
  if (!plan.paceTarget || plan.runId !== state.runId) return null;
  return <p className="small pace-target-chip">Target {formatPace(plan.paceTarget.minSecPerKm)}–{formatPace(plan.paceTarget.maxSecPerKm)} /km</p>;
}

// "N hexes just lost in <region>" with a tap to the map. At most one new banner a minute (live-loss.js).
// With the lost cell known, the overtake pulse (lazy chunk) marks it on a mini-map: Ember, 1.2 s, a thwump haptic.
export function LiveLossBanner({ watcher = liveLossWatcher }) {
  const navigate = useNavigate(), s = useSyncExternalStore(watcher.subscribe, watcher.getSnapshot);
  if (!s.banner) return null;
  return <div className="live-loss"><Banner className="live-loss-banner" tone="warn" action="View map" onAction={() => { watcher.dismiss(); navigate('/map'); }} onDismiss={() => watcher.dismiss()}>
    {lossText(s.banner)}
  </Banner>{s.banner.cell && <Suspense fallback={null}><OvertakePulse key={s.banner.at} cell={s.banner.cell}/></Suspense>}</div>;
}

export function PlannedRouteRow({ plans = planStore }) {
  const { state } = useRecorder(), plan = usePlan(plans);
  if (!plan.route || plan.runId !== state.runId) return null;
  return <ListRow to="/map" icon="route" label={plan.route.name} subtitle={`Planned route · ${formatDistance(plan.route.distanceM)} · shown on the map`}/>;
}

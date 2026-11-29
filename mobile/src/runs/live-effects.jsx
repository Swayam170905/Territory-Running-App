import { useEffect, useSyncExternalStore } from 'react';
import { useRecorder } from './context.jsx';
import { getRunPrefs, subscribeRunPrefs } from './prefs.js';
import { liveStore } from './live-store.js';
import { createWakeLock, cueText, speak, splitPace, paceSeconds } from './live.js';
import { distanceLabel, timeLabel } from './format.js';
import { Button, ListRow, Section } from '../ui/index.jsx';

export const useRunPrefs = () => useSyncExternalStore(subscribeRunPrefs, getRunPrefs);
const useLive = (store = liveStore) => useSyncExternalStore(store.subscribe, store.getSnapshot);

// Headless. Mounted once above the router so cues, splits and the wake lock keep working on any tab.
// Everything here only observes recorder state: it never calls the recorder, so it cannot change,
// delay or lose recorded points, and it never touches Finish or uploads.
export function RunLiveEffects({ store = liveStore }) {
  const { state } = useRecorder(), prefs = useRunPrefs();
  const active = state.state === 'ACTIVE' || state.state === 'PAUSED';
  useEffect(() => {
    if (!active || !prefs.keepAwake) return undefined;
    const lock = createWakeLock(); lock.acquire();
    return () => lock.release();
  }, [active, prefs.keepAwake]);
  const tracking = active && (prefs.audioCues || prefs.liveSplits);
  const { runId, units, distanceM, elapsedMs } = state;
  useEffect(() => {
    if (!active) { store.clear(); return; }
    if (!tracking) return;
    try {
      const crossed = store.sample({ runId, units: units || 'km', distanceM, elapsedMs });
      // Announce only the latest split, and not while paused, so a late sample never replays old km.
      if (prefs.audioCues && crossed.length && state.state === 'ACTIVE') speak(cueText(crossed.at(-1), units || 'km'));
    } catch { /* Cues and splits are optional; recording is unaffected. */ }
  }, [active, tracking, runId, units, distanceM, elapsedMs, prefs.audioCues, state.state, store]);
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

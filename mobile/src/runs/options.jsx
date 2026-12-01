import { useState } from 'react';
import { useAuth } from '../auth/context.jsx';
import { Button, InlineNotice, SelectField, Switch, TextField } from '../ui/index.jsx';
import { runSetup, useRunSetup } from './setup.js';
import { formatPace, paceTargetFrom } from './pace.js';
import { voiceAvailable } from './live.js';
import { useWorkouts } from '../workouts/store.js';
import { formatDistance, summary } from '../workouts/model.js';
import { useRoutes } from '../routes/store.js';

// Run start sheet options: pace target, interval workout and planned route for the next run. All optional and
// device-local; they are copied onto the run when it starts. Saving happens as the runner edits (no extra button).
export function RunOptions({ store = runSetup }) {
  const { state: session } = useAuth(), setup = useRunSetup(store), workouts = useWorkouts(), routes = useRoutes(session.user?.id);
  const [pace, setPace] = useState(() => ({ on: Boolean(setup.paceTarget), fast: setup.paceTarget ? formatPace(setup.paceTarget.minSecPerKm) : '5:00', slow: setup.paceTarget ? formatPace(setup.paceTarget.maxSecPerKm) : '6:00', error: '' }));
  const workout = workouts.find(w => w.id === setup.workoutId), route = routes.find(r => r.id === setup.routeId);
  function commit(next) {
    setPace(next);
    if (!next.on) { store.update({ paceTarget: null }); return; }
    const r = paceTargetFrom(next.fast, next.slow);
    if (r.error) { setPace({ ...next, error: r.error }); store.update({ paceTarget: null }); }
    else { setPace({ ...next, error: '' }); store.update({ paceTarget: r.target }); }
  }
  return <div className="run-options">
    <Switch label="Pace target" checked={pace.on} onChange={e => commit({ ...pace, on: e.target.checked })}/>
    {pace.on && <div className="pace-fields">
      <TextField label="Fastest (min/km)" inputMode="decimal" autoComplete="off" value={pace.fast} maxLength={5} onChange={e => setPace({ ...pace, fast: e.target.value })} onBlur={() => commit(pace)}/>
      <TextField label="Slowest (min/km)" inputMode="decimal" autoComplete="off" value={pace.slow} maxLength={5} onChange={e => setPace({ ...pace, slow: e.target.value })} onBlur={() => commit(pace)}/>
    </div>}
    {pace.on && pace.error && <InlineNotice error>{pace.error}</InlineNotice>}
    {pace.on && !pace.error && <p className="small">Voice says “too fast” or “too slow”, at most once a minute each.{voiceAvailable() ? '' : ' Voice is not available on this phone.'}</p>}
    <SelectField label="Interval workout" value={workout ? workout.id : ''} onChange={e => store.update({ workoutId: e.target.value || null })}
      options={[{ value: '', label: 'None' }, ...workouts.map(w => ({ value: w.id, label: w.name }))]}
      help={workout ? summary(workout) : workouts.length ? 'Steps are spoken as they start.' : 'No saved workouts yet.'}/>
    {!workouts.length && <Button variant="ghost" size="sm" to="/workout/intervals/new">Build a workout</Button>}
    <SelectField label="Planned route" value={route ? route.id : ''} onChange={e => store.update({ routeId: e.target.value || null })}
      options={[{ value: '', label: 'None' }, ...routes.map(r => ({ value: r.id, label: r.name }))]}
      help={route ? `${formatDistance(route.distanceM)} · shown faintly on the map while you run` : routes.length ? 'Shown faintly on the map while you run.' : 'Plan one on the map.'}/>
  </div>;
}

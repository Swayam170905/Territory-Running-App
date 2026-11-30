import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ActionBar, Button, Card, Dialog, EmptyState, Icon, InlineNotice, SegmentedControl, TextField, useToast } from '../ui/index.jsx';
import { runSetup, useRunSetup } from '../runs/setup.js';
import { deleteWorkout, findWorkout, saveWorkout, useWorkouts } from './store.js';
import { LIMITS, expandSteps, formatDistance, formatDuration, formatStep, parseStepValue, summary } from './model.js';
import { storageWritable } from '../platform/storage-check.js';
import './workouts.css';

const NOT_SAVED = 'This phone is not saving app data right now, so workouts last only until the app closes.';

// Saved interval workouts. Device-local: works offline, nothing is uploaded.
export function IntervalsPage({ store, setup = runSetup }) {
  const templates = useWorkouts(store), chosen = useRunSetup(setup), [confirm, setConfirm] = useState(null), show = useToast();
  const writable = storageWritable();
  const choose = id => { setup.update({ workoutId: chosen.workoutId === id ? null : id }); show?.(chosen.workoutId === id ? 'Workout removed from your next run.' : 'Workout set for your next run.'); };
  return <><section className="intervals-page"><h1>Interval workouts</h1>
    {!writable && <InlineNotice error>{NOT_SAVED}</InlineNotice>}
    {templates.length === 0 ? <EmptyState art="runs" title="No workouts yet" action={<Button to="/workout/intervals/new"><Icon name="plus" width="18" height="18"/>Build a workout</Button>}>
      Repeat a fast stretch by time or distance, with easy recovery in between. Your phone speaks each step as it starts.</EmptyState> : <>
      <ul className="interval-list">{templates.map(t => <li key={t.id}><Card className="interval-card">
        <div className="interval-card-head"><h2 dir="auto">{t.name}</h2>{chosen.workoutId === t.id && <span className="interval-chip">Next run</span>}</div>
        <p className="small">{summary(t)}</p>
        <div className="interval-actions">
          <Button variant="secondary" size="sm" aria-pressed={chosen.workoutId === t.id} onClick={() => choose(t.id)}>{chosen.workoutId === t.id ? 'Remove from next run' : 'Use for next run'}</Button>
          <Button variant="ghost" size="sm" to={`/workout/intervals/${t.id}`} aria-label={`Edit ${t.name}`}>Edit</Button>
          <Button variant="ghost" size="sm" aria-label={`Delete ${t.name}`} onClick={() => setConfirm(t)}>Delete</Button>
        </div>
      </Card></li>)}</ul>
      {templates.length >= LIMITS.maxTemplates && <p className="small">You can keep {LIMITS.maxTemplates} workouts. Delete one to add another.</p>}
    </>}
    <p className="small">Workouts are saved on this phone and work offline. Pausing freezes the current step; Resume continues it.</p>
    {confirm && <Dialog title="Delete this workout?" onClose={() => setConfirm(null)}>
      <p>“{confirm.name}” is removed from this phone. Runs you already recorded are not affected.</p>
      <Button variant="danger" block onClick={() => { deleteWorkout(confirm.id, store); if (chosen.workoutId === confirm.id) setup.update({ workoutId: null }); setConfirm(null); show?.('Workout deleted.'); }}>Delete workout</Button>
      <Button variant="secondary" block onClick={() => setConfirm(null)}>Keep it</Button>
    </Dialog>}
  </section>
  {templates.length > 0 && <ActionBar><Button block to="/workout/intervals/new" disabled={templates.length >= LIMITS.maxTemplates}><Icon name="plus" width="18" height="18"/>New workout</Button></ActionBar>}</>;
}

const KIND_OPTIONS = [{ value: 'time', label: 'Time' }, { value: 'distance', label: 'Distance' }];
const OPTIONAL_OPTIONS = [{ value: 'none', label: 'None' }, ...KIND_OPTIONS];
const toText = step => (step ? (step.kind === 'time' ? formatDuration(step.value) : String(step.value)) : '');
const field = step => ({ kind: step ? step.kind : 'none', text: toText(step) });
const DEFAULTS = { name: '', repeats: 6, work: { kind: 'distance', text: '400' }, recovery: { kind: 'time', text: '1:30' }, warmup: { kind: 'time', text: '10:00' }, cooldown: { kind: 'time', text: '5:00' } };

function StepField({ legend, value, onChange, optional = false, error }) {
  return <fieldset className="step-field"><legend>{legend}</legend>
    <SegmentedControl label={`${legend}: type`} options={optional ? OPTIONAL_OPTIONS : KIND_OPTIONS} value={value.kind} onChange={kind => onChange({ kind, text: kind === value.kind ? value.text : kind === 'time' ? '1:00' : kind === 'distance' ? '400' : '' })}/>
    {value.kind !== 'none' && <TextField label={value.kind === 'time' ? 'Duration (m:ss)' : 'Distance (metres, or km like 1.5km)'} inputMode={value.kind === 'time' ? 'numeric' : 'decimal'} autoComplete="off"
      value={value.text} maxLength={9} error={error} onChange={e => onChange({ ...value, text: e.target.value })}/>}
    {value.kind === 'none' && error && <p className="field-help error-text" role="alert">{error}</p>}
  </fieldset>;
}

// Create (no :id) or edit one template. Inline errors; the form keeps its values on failure.
export function IntervalBuilderPage({ store }) {
  const { id } = useParams(), navigate = useNavigate(), show = useToast();
  const existing = id ? findWorkout(id, store) : null;
  const [form, setForm] = useState(() => existing ? { name: existing.name, repeats: existing.repeats, work: field(existing.work), recovery: field(existing.recovery), warmup: field(existing.warmup), cooldown: field(existing.cooldown) } : DEFAULTS);
  const [errors, setErrors] = useState({});
  if (id && !existing) return <section><h1>Workout not found</h1><EmptyState art="search" title="This workout is gone" action={<Button to="/workout/intervals">Back to workouts</Button>}>It may have been deleted on this phone.</EmptyState></section>;
  const set = (key, value) => { setForm(f => ({ ...f, [key]: value })); setErrors(e => ({ ...e, [key]: undefined })); };
  const step = (key, required) => {
    const v = form[key];
    if (v.kind === 'none') return required ? undefined : null;
    const value = parseStepValue(v.kind, v.text);
    return value === null ? { kind: v.kind, value: NaN } : { kind: v.kind, value };
  };
  const input = { id: existing?.id, name: form.name, repeats: form.repeats, work: step('work', true), recovery: step('recovery'), warmup: step('warmup'), cooldown: step('cooldown') };
  let preview = null;
  try { if (input.work && Number.isFinite(input.work.value)) preview = expandSteps({ ...input, recovery: input.recovery && Number.isFinite(input.recovery.value) ? input.recovery : null, warmup: input.warmup && Number.isFinite(input.warmup.value) ? input.warmup : null, cooldown: input.cooldown && Number.isFinite(input.cooldown.value) ? input.cooldown : null }); } catch { preview = null; }
  const total = preview && { time: preview.filter(s => s.kind === 'time').reduce((t, s) => t + s.value, 0), dist: preview.filter(s => s.kind === 'distance').reduce((t, s) => t + s.value, 0) };
  const submit = event => {
    event.preventDefault();
    const result = saveWorkout(input, store);
    if (result.errors) { setErrors(result.errors); return; }
    show?.(existing ? 'Workout saved.' : 'Workout created.');
    navigate('/workout/intervals', { replace: true });
  };
  return <section className="interval-builder"><h1>{existing ? 'Edit workout' : 'New workout'}</h1>
    {!storageWritable() && <InlineNotice error>{NOT_SAVED}</InlineNotice>}
    <form onSubmit={submit} noValidate>
      <TextField label="Name" value={form.name} maxLength={LIMITS.name} autoComplete="off" error={errors.name} onChange={e => set('name', e.target.value)} placeholder="6 × 400 m"/>
      <StepField legend="Warm-up" optional value={form.warmup} error={errors.warmup} onChange={v => set('warmup', v)}/>
      <fieldset className="step-field"><legend>Repeats</legend>
        <div className="stepper" role="group" aria-label="Repeats">
          <Button variant="secondary" aria-label="Fewer repeats" disabled={form.repeats <= LIMITS.repeats[0]} onClick={() => set('repeats', Math.max(LIMITS.repeats[0], form.repeats - 1))}>−</Button>
          <output aria-live="polite" className="stepper-value">{form.repeats}</output>
          <Button variant="secondary" aria-label="More repeats" disabled={form.repeats >= LIMITS.repeats[1]} onClick={() => set('repeats', Math.min(LIMITS.repeats[1], form.repeats + 1))}>+</Button>
        </div>
        {errors.repeats && <p className="field-help error-text" role="alert">{errors.repeats}</p>}
      </fieldset>
      <StepField legend="Each interval" value={form.work} error={errors.work} onChange={v => set('work', v)}/>
      <StepField legend="Recovery between intervals" optional value={form.recovery} error={errors.recovery} onChange={v => set('recovery', v)}/>
      <StepField legend="Cool-down" optional value={form.cooldown} error={errors.cooldown} onChange={v => set('cooldown', v)}/>
      {preview && <p className="small interval-total" role="status">{preview.length} steps{total.time ? ` · ${formatDuration(total.time)} timed` : ''}{total.dist ? ` · ${formatDistance(total.dist)} measured` : ''}. First: {formatStep(preview[0])}.</p>}
      <ActionBar className="interval-form-actions"><Button variant="secondary" block to="/workout/intervals">Cancel</Button><Button type="submit" block>Save workout</Button></ActionBar>
    </form>
  </section>;
}

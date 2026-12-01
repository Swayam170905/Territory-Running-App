import { useCallback, useState } from 'react';
import { useAuth } from '../auth/context.jsx';
import { Link } from 'react-router';
import { Banner, Button, Chip, InlineNotice, ListRow, Section, Sheet, Switch, TextField, useToast } from '../ui/index.jsx';
import { useResource } from '../pages/use-resource.js';
import { errText, useOnline } from './shared.js';
import './social.css';

// Shoe chips for the run. Only unretired gear is offered; a failed load never blocks saving the other details.
function ShoePicker({ value, onChange }) {
  const { auth } = useAuth(), load = useCallback(() => auth.api.request('/api/me/gear?retired=false'), [auth]), data = useResource(load);
  if (data.phase === 'loading') return <p className="small" role="status">Loading your shoes…</p>;
  if (data.phase === 'error') return <InlineNotice error action="Retry" onAction={data.reload}>Your shoes could not be loaded.</InlineNotice>;
  const gear = data.value?.gear || [];
  if (!gear.length) return <p className="small">Track shoe mileage. <Link to="/you/gear">Add your shoes</Link></p>;
  return <div className="shoe-picker" role="group" aria-labelledby="shoe-label"><p id="shoe-label" className="small">Which shoes?</p>
    <div className="chip-row">{gear.map(g => <Chip key={g.id} selected={value === g.id} onClick={() => onChange(value === g.id ? null : g.id)} aria-label={`Shoes: ${g.name}`}>{g.name}</Chip>)}
      {value && !gear.some(g => g.id === value) && <Chip selected onClick={() => onChange(null)}>Retired pair</Chip>}</div></div>;
}

const EFFORT = Array.from({ length: 10 }, (_, i) => i + 1);

// Optional details for a finished run. Saving never gates the run itself: the run is already stored.
export function EditRunSheet({ run, onClose, onSaved }) {
  const { auth } = useAuth(), online = useOnline();
  const [title, setTitle] = useState(run.title || ''), [notes, setNotes] = useState(run.description || ''), [effort, setEffort] = useState(run.perceivedEffort ?? null), [hidden, setHidden] = useState(!!run.hiddenFromFeed), [gearId, setGearId] = useState(run.gearId ?? null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const changes = {};
  if (title.trim() !== (run.title || '')) changes.title = title.trim() || null;
  if (notes.trim() !== (run.description || '')) changes.description = notes.trim() || null;
  if (effort !== (run.perceivedEffort ?? null)) changes.perceivedEffort = effort;
  if (hidden !== !!run.hiddenFromFeed) changes.hiddenFromFeed = hidden;
  if (gearId !== (run.gearId ?? null)) changes.gearId = gearId;
  const dirty = Object.keys(changes).length > 0;
  const save = async event => {
    event.preventDefault(); if (busy || !dirty) return;
    setBusy(true); setError('');
    try { const r = await auth.api.request(`/api/runs/${run.id}`, { method: 'PATCH', body: changes }); onSaved?.(r?.run || { ...run, ...changes }); onClose(); }
    catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return <Sheet title="Edit run" onClose={onClose}>
    <form className="stack" onSubmit={save}>
      {!online && <Banner tone="error">You are offline. Your edits stay here until you reconnect.</Banner>}
      <TextField label="Title" value={title} maxLength={80} onChange={e => setTitle(e.target.value)} placeholder="Morning loop" autoComplete="off"/>
      <div className="ui-field field"><label htmlFor="run-notes">Notes</label><textarea id="run-notes" rows={3} maxLength={500} value={notes} onChange={e => setNotes(e.target.value)}/></div>
      <div role="group" aria-labelledby="effort-label"><p id="effort-label" className="small">How did it feel? 1 is easy, 10 is all out.</p>
        <div className="chip-row effort-chips">{EFFORT.map(n => <Chip key={n} selected={effort === n} onClick={() => setEffort(effort === n ? null : n)} aria-label={`Effort ${n} of 10`}>{n}</Chip>)}</div></div>
      <ShoePicker value={gearId} onChange={setGearId}/>
      <Switch label="Hide from feed" checked={hidden} onChange={e => setHidden(e.target.checked)}/>
      <p className="small">Hidden runs stay in your history but followers will not see them or be able to react.</p>
      {error && <InlineNotice error>{error}</InlineNotice>}
      <Button type="submit" block loading={busy} disabled={!dirty || !online} reason={!dirty ? 'Change something to save.' : !online ? 'Reconnect to save.' : undefined}>Save changes</Button>
      <Button type="button" variant="secondary" block onClick={onClose}>Not now</Button>
    </form>
  </Sheet>;
}

const summary = run => [run.title, run.perceivedEffort ? `Felt ${run.perceivedEffort}/10` : '', run.hiddenFromFeed ? 'Hidden from feed' : '', run.gearId ? 'Shoes set' : ''].filter(Boolean).join(' · ') || 'Add a title, notes or how it felt';

// Row that opens the sheet. With only a runId it loads the run itself (run summary); with `run` it reuses it (run detail).
export function EditRunRow({ runId, run: given, onSaved }) {
  const { auth } = useAuth(), show = useToast(), [open, setOpen] = useState(false), [local, setLocal] = useState(null);
  const load = useCallback(() => given ? Promise.resolve({ run: given }) : auth.api.request(`/api/runs/${runId}?pointLimit=1`), [auth, runId, given]);
  const data = useResource(load), run = local || data.value?.run;
  if (data.phase === 'error' && !run) return <Section><InlineNotice error action="Retry" onAction={data.reload}>Run details could not be loaded.</InlineNotice></Section>;
  if (!run) return null;
  return <Section><ListRow label="Edit run" subtitle={summary(run)} onClick={() => setOpen(true)}/>
    {open && <EditRunSheet run={run} onClose={() => setOpen(false)} onSaved={saved => { setLocal({ ...run, ...saved }); onSaved?.(saved); show?.('Run updated.'); }}/>}</Section>;
}

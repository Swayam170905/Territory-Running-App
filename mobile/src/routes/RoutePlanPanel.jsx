import { useState } from 'react';
import { Button, Icon, InlineNotice, Sheet, TextField } from '../ui/index.jsx';
import { formatDistance } from '../workouts/model.js';
import { MAX_WAYPOINTS, planSummaryText, straightDistance } from './plan.js';
import { cleanName } from './store.js';

// Bottom panel of the Map's plan mode. Stateless about the map: the page passes waypoints and the server plan.
export function RoutePlanPanel({ waypoints, plan, busy, error, online = true, onUndo, onClear, onPreview, onSave, onClose }) {
  const metres = plan ? plan.distanceM : Math.round(straightDistance(waypoints));
  return <section className="plan-panel" aria-label="Plan a route">
    <div className="plan-panel-head"><h2>Plan a route</h2><button type="button" className="plan-close" aria-label="Close route planner" onClick={onClose}><Icon name="close"/></button></div>
    <p className="small" role="status">{waypoints.length === 0 ? 'Tap the map to add your first point.' : waypoints.length === 1 ? 'Tap the map to add the next point.'
      : `${waypoints.length} points · ${formatDistance(Math.round(metres))}${plan ? ` · ${plan.cells.length} hexes: ${planSummaryText(plan.summary)}` : ''}`}</p>
    {waypoints.length >= MAX_WAYPOINTS && <p className="small">That is the most points one route can have.</p>}
    {!online && <InlineNotice>You are offline. Previewing and saving a route need a connection.</InlineNotice>}
    {error && <InlineNotice error>{error}</InlineNotice>}
    <div className="plan-actions">
      <Button variant="secondary" size="sm" disabled={!waypoints.length || busy} onClick={onUndo}><Icon name="undo" width="18" height="18"/>Undo</Button>
      <Button variant="ghost" size="sm" disabled={!waypoints.length || busy} onClick={onClear}>Clear</Button>
      {plan ? <Button size="sm" onClick={onSave}>Save route</Button>
        : <Button size="sm" loading={busy} disabled={waypoints.length < 2 || !online} reason={waypoints.length < 2 ? undefined : !online ? 'Needs a connection.' : undefined} onClick={onPreview}>Preview hexes</Button>}
    </div>
  </section>;
}

export function SaveRouteSheet({ onSave, onClose }) {
  const [name, setName] = useState(''), [error, setError] = useState('');
  const submit = e => { e.preventDefault(); const c = cleanName(name); if (c.error) { setError(c.error); return; } const r = onSave(c.name); if (r?.error) setError(r.error); };
  return <Sheet title="Save route" onClose={onClose}><form onSubmit={submit} noValidate>
    <TextField label="Route name" value={name} maxLength={40} autoComplete="off" error={error} onChange={e => { setName(e.target.value); setError(''); }} data-autofocus/>
    <p className="small">Saved on this phone for your account. Choose it on the Run start sheet to see it on the map while you run.</p>
    <div className="editor-actions"><Button type="submit" block>Save route</Button><Button variant="ghost" block onClick={onClose}>Cancel</Button></div>
  </form></Sheet>;
}

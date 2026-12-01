import { useState } from 'react';
import { useAuth } from '../auth/context.jsx';
import { ActionBar, Button, Card, Dialog, EmptyState, Icon, InlineNotice, useToast } from '../ui/index.jsx';
import '../workouts/workouts.css';
import { runSetup, useRunSetup } from '../runs/setup.js';
import { formatDistance } from '../workouts/model.js';
import { storageWritable } from '../platform/storage-check.js';
import { MAX_ROUTES, deleteRoute, useRoutes } from './store.js';

// Planned routes saved on this phone for the signed-in account. Works offline.
export function RoutesPage({ setup = runSetup }) {
  const { state } = useAuth(), userId = state.user?.id, routes = useRoutes(userId), chosen = useRunSetup(setup), show = useToast(), [confirm, setConfirm] = useState(null);
  const choose = id => { setup.update({ routeId: chosen.routeId === id ? null : id }); show?.(chosen.routeId === id ? 'Route removed from your next run.' : 'Route set for your next run.'); };
  return <><section><h1>Planned routes</h1>
    {!storageWritable() && <InlineNotice error>This phone is not saving app data right now, so routes last only until the app closes.</InlineNotice>}
    {routes.length === 0 ? <EmptyState art="runs" title="No routes yet" action={<Button to="/map?plan=1"><Icon name="route" width="18" height="18"/>Plan a route</Button>}>Tap points on the map to sketch a route and see which hexes it crosses.</EmptyState> : <>
      <ul className="interval-list">{routes.map(r => <li key={r.id}><Card className="interval-card">
        <div className="interval-card-head"><h2 dir="auto">{r.name}</h2>{chosen.routeId === r.id && <span className="interval-chip">Next run</span>}</div>
        <p className="small">{formatDistance(r.distanceM)} · {r.cells.length} {r.cells.length === 1 ? 'hex' : 'hexes'} · {r.waypoints.length} points</p>
        <div className="interval-actions">
          <Button variant="secondary" size="sm" aria-pressed={chosen.routeId === r.id} onClick={() => choose(r.id)}>{chosen.routeId === r.id ? 'Remove from next run' : 'Use for next run'}</Button>
          <Button variant="ghost" size="sm" aria-label={`Delete ${r.name}`} onClick={() => setConfirm(r)}>Delete</Button>
        </div>
      </Card></li>)}</ul>
      <p className="small">The route chosen for your next run shows faintly on the map while you record.</p>
    </>}
    {confirm && <Dialog title="Delete this route?" onClose={() => setConfirm(null)}><p>“{confirm.name}” is removed from this phone.</p>
      <Button variant="danger" block onClick={() => { deleteRoute(userId, confirm.id); if (chosen.routeId === confirm.id) setup.update({ routeId: null }); setConfirm(null); show?.('Route deleted.'); }}>Delete route</Button>
      <Button variant="secondary" block onClick={() => setConfirm(null)}>Keep it</Button></Dialog>}
  </section>
  {routes.length > 0 && <ActionBar><Button block to="/map?plan=1" disabled={routes.length >= MAX_ROUTES}><Icon name="plus" width="18" height="18"/>Plan another route</Button></ActionBar>}</>;
}

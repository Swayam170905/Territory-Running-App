import { useCallback, useState } from 'react';
import { useAuth } from '../auth/context.jsx';
import { Avatar, Banner, Button, EmptyState, ErrorState, ListRow, Section, Skeleton, useToast } from '../ui/index.jsx';
import { useResource } from '../pages/use-resource.js';
import { errText, useOnline } from './shared.js';
import './social.css';

// Entry row for Community > Runners. Shows the pending count only when there is one.
export function RequestsRow() {
  const { auth } = useAuth(), load = useCallback(() => auth.api.request('/api/me/follow-requests?limit=1'), [auth]), data = useResource(load);
  const n = data.value?.count || 0;
  return <Section><ListRow to="/community/requests" icon="users" label="Follow requests" subtitle={n ? 'People waiting for your answer' : 'Nobody is waiting'} value={n ? String(n) : undefined}/></Section>;
}

export function RequestsPage() {
  const { auth } = useAuth(), show = useToast(), online = useOnline();
  const load = useCallback(() => auth.api.request('/api/me/follow-requests?limit=50'), [auth]), data = useResource(load);
  const [done, setDone] = useState([]), [busyId, setBusyId] = useState('');
  const answer = async (person, verb) => {
    if (busyId) return;
    const key = person.requestId; setBusyId(key);
    try { await auth.api.request(`/api/me/follow-requests/${key}/${verb}`, { method: 'POST', body: {} }); setDone(d => [...d, key]); show?.(verb === 'accept' ? (person.canOpen ? `${person.displayName} now follows you.` : 'Request accepted.') : 'Request declined.'); }
    catch (e) { show?.(e?.status === 404 ? 'That request is no longer there.' : errText(e)); if (e?.status === 404) setDone(d => [...d, key]); }
    finally { setBusyId(''); }
  };
  const people = (data.value?.requests || []).filter(p => !done.includes(p.requestId));
  return <section className="community-page"><h1>Follow requests</h1>
    {!online && <Banner tone="error">You are offline. Answering needs a connection.</Banner>}
    {data.phase === 'loading' && !data.value && <Skeleton shape="row" lines={3} label="Loading requests…"/>}
    {data.phase === 'error' && !data.value && <ErrorState onRetry={data.reload}>{data.error}</ErrorState>}
    {data.value && (people.length === 0 ? <EmptyState art="friends" title="No requests right now">When someone asks to follow your followers-only profile, they appear here. A declined runner is not told.</EmptyState>
      : <Section><ul className="person-list" aria-label="Follow requests">{people.map((p, i) => <li key={p.requestId || `hidden-${i}`} className="person-row request-row">
        <Avatar id={p.avatarId || 0} color={p.avatarColor} size={40}/><div className="person-name"><strong dir="auto">{p.displayName}</strong>{!p.canOpen && <span className="small">Private profile. Only you see this request.</span>}</div>
        {p.requestId && <div className="request-actions"><Button variant="secondary" size="sm" disabled={!!busyId || !online} aria-label={p.canOpen ? `Accept ${p.displayName}` : 'Accept private runner'} onClick={() => answer(p, 'accept')}>Accept</Button>
          <Button variant="ghost" size="sm" disabled={!!busyId || !online} aria-label={p.canOpen ? `Decline ${p.displayName}` : 'Decline private runner'} onClick={() => answer(p, 'decline')}>Decline</Button></div>}</li>)}</ul></Section>)}
  </section>;
}

import { useCallback, useState } from 'react';
import { useAuth } from '../auth/context.jsx';
import { Avatar, Banner, Button, EmptyState, ErrorState, Section, Skeleton, useToast } from '../ui/index.jsx';
import { useResource } from '../pages/use-resource.js';
import { SettingsFrame } from '../pages/profile-pages.jsx';
import { errText, useOnline } from './shared.js';
import './social.css';

// Settings > Privacy > Blocked runners. Unblocking is instant and reversible (block again from a comment or a card).
export function BlockedPage() {
  const { auth } = useAuth(), show = useToast(), online = useOnline();
  const load = useCallback(() => auth.api.request('/api/me/blocks?limit=50'), [auth]), data = useResource(load);
  const [gone, setGone] = useState([]), [busyId, setBusyId] = useState('');
  const unblock = async person => {
    if (busyId) return;
    setBusyId(person.id); setGone(g => [...g, person.id]);
    try { await auth.api.request(`/api/users/${person.id}/block`, { method: 'DELETE' }); show?.(`${person.displayName} is unblocked.`); }
    catch (e) { setGone(g => g.filter(id => id !== person.id)); show?.(errText(e)); }
    finally { setBusyId(''); }
  };
  const people = (data.value?.blocks || []).filter(p => !gone.includes(p.id));
  return <SettingsFrame title="Blocked runners">
    {!online && <Banner tone="error">You are offline. Changes need a connection.</Banner>}
    {data.phase === 'loading' && !data.value && <Skeleton shape="row" lines={3} label="Loading blocked runners…"/>}
    {data.phase === 'error' && !data.value && <ErrorState onRetry={data.reload}>{data.error}</ErrorState>}
    {data.value && (people.length === 0 ? <EmptyState art="friends" title="No blocked runners">Blocked runners cannot see your runs, kudos or comments, and you cannot see theirs. Block someone from a comment or feed card.</EmptyState>
      : <Section><ul className="person-list" aria-label="Blocked runners">{people.map(p => <li key={p.id} className="person-row">
        <Avatar id={p.avatarId || 0} color={p.avatarColor} size={40}/><div className="person-name"><strong dir="auto">{p.displayName}</strong></div>
        <Button variant="secondary" size="sm" disabled={!!busyId || !online} aria-label={`Unblock ${p.displayName}`} onClick={() => unblock(p)}>Unblock</Button></li>)}</ul></Section>)}
  </SettingsFrame>;
}

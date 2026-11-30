import { useCallback } from 'react';
import { useParams } from 'react-router';
import { useAuth } from '../auth/context.jsx';
import { Avatar, EmptyState, ErrorState, Section, Skeleton } from '../ui/index.jsx';
import { useResource } from '../pages/use-resource.js';
import { FollowButton } from '../pages/community-pages.jsx';
import './social.css';

// Another runner's profile. A followers-only profile the viewer has not been accepted for (or a pending request) is a 404 here: nothing beyond the follow state is shown.
export function RunnerPage() {
  const { id } = useParams(), { auth } = useAuth();
  const load = useCallback(() => auth.api.request(`/api/users/${id}/profile`), [auth, id]), data = useResource(load);
  const p = data.value?.profile, v = data.value?.viewer;
  const hidden = data.phase === 'error' && data.status === 404;
  return <section className="community-page"><h1>Runner</h1>
    {data.phase === 'loading' && !p && <Skeleton shape="row" lines={2} label="Loading profile…"/>}
    {data.phase === 'error' && !hidden && <ErrorState onRetry={data.reload}>{data.error}</ErrorState>}
    {hidden && <EmptyState art="search" title="This profile is not available">It may be private, followers-only, or no longer exist.</EmptyState>}
    {p && <Section><div className="person-row"><Avatar id={p.avatarId || 0} color={p.avatarColor} size={56}/>
      <div className="person-name"><strong dir="auto">{p.displayName}</strong>{p.homeRegion && <span className="small">{p.homeRegion.name}</span>}</div>
      <FollowButton person={{ id: p.id, displayName: p.displayName, following: v?.following, requested: v?.requested }}/></div>
      {p.bio && <p dir="auto">{p.bio}</p>}</Section>}
  </section>;
}

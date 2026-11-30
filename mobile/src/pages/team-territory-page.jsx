import { useCallback } from 'react';
import { useAuth } from '../auth/context.jsx';
import { Button, EmptyState, ErrorState, Hero, Section, Skeleton, Stat, StatRow } from '../ui/index.jsx';
import { useResource } from './use-resource.js';
import { Person } from './community-pages.jsx';

// Team territory: cells the team's current members hold that they claimed this season. Derived by the server at
// read time, so a runner who leaves stops counting at once. Runners hidden from leaderboards are not counted.
export function TeamTerritoryPage() {
  const { auth } = useAuth(), load = useCallback(() => auth.api.request('/api/teams/me/territory'), [auth]), data = useResource(load), v = data.value;
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const season = v?.season;
  return <section className="team-territory"><Hero title="Team territory" tone="accent" large={!season}
    value={season ? v.team.hexes : undefined} count unit={season ? (v.team.hexes === 1 ? 'hex' : 'hexes') : undefined}
    label={season ? <><strong dir="auto" className="team-name" style={{ '--team': v.team.colorHex }}>{v.team.name}</strong> this season</> : undefined}>
    {season && <StatRow label="Team standing"><Stat value={v.team.rank ? `#${v.team.rank}` : '—'} label="Team rank"/><Stat value={season.daysLeft} label={`${season.daysLeft === 1 ? 'day' : 'days'} left in ${season.name}`}/></StatRow>}
  </Hero>
    {data.phase === 'loading' && !v && <Skeleton label="Loading team territory…"/>}
    {data.phase === 'error' && !v && (data.status === 404 ? <EmptyState art="teams" title="No team yet" action={<Button to="/community">Find a team</Button>}>Join or create a team on the Community tab, then your shared territory shows here.</EmptyState>
      : <ErrorState onRetry={data.reload}>{offline ? 'You are offline. Team territory needs a connection.' : data.error}</ErrorState>)}
    {v && !v.season && <EmptyState art="teams" title="No season is running">Team territory counts the cells your members claim during a season. It starts again with the next season.</EmptyState>}
    {v && v.season && <>
      <Section title="Who holds it">{v.members.length === 0 ? <EmptyState compact art="teams" title="No ranked members yet">Members who allow leaderboards and hold cells appear here.</EmptyState>
        : <ul className="person-list">{v.members.map((m, i) => <Person key={m.id || `m${i}`} person={m} mine={m.isMe} sub={`${m.hexes} ${m.hexes === 1 ? 'hex' : 'hexes'} this season`}/>)}</ul>}
        <p className="small">Members hidden from leaderboards are not counted or listed. Private profiles show as “Runner”.</p></Section>
      <Section title="Teams this season">{v.board.length === 0 ? <EmptyState compact art="teams" title="No team holds territory yet">A valid run claims the first cells.</EmptyState>
        : <ol className="board-list">{v.board.map(t => <li key={t.id} className="person-row" aria-current={t.isMine || undefined}><span className="board-rank">#{t.rank}</span>
          <div className="person-name"><strong dir="auto" className="team-name" style={{ '--team': t.colorHex }}>{t.name}</strong><span className="small">{t.members} runners{t.isMine ? ' · your team' : ''}</span></div>
          <b>{t.hexes}</b></li>)}</ol>}</Section>
    </>}
  </section>;
}

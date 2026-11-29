import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../auth/context.jsx';
import { Avatar, Banner, Button, Card, EmptyState, ErrorState, Icon, Section, Segmented, Skeleton, useToast } from '../ui/index.jsx';
import { useResource } from '../pages/use-resource.js';
import { useUnits } from '../stats/pages.jsx';
import { errText, useOnline } from '../social/shared.js';
import { METRIC_NOUN, percentOf, valueLabel, whenLabel } from './format.js';
import './challenges.css';

export function ProgressBar({ percent, label }) {
  return <div className="challenge-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><span style={{ width: `${percent}%` }}/></div>;
}

function ChallengeCard({ c, units }) {
  const pct = percentOf(c.progress, c.targetValue);
  const state = c.completed ? 'Finished' : c.joined ? `${pct}%` : c.status === 'UPCOMING' ? 'Not started' : 'Not joined';
  return <li><Card to={`/challenges/${c.id}`} className="challenge-card" aria-label={`${c.title}. ${whenLabel(c)}. ${c.completed ? 'You finished this challenge.' : c.joined ? `${pct} percent done.` : 'You have not joined.'}`}>
    <div className="challenge-card-top"><strong dir="auto">{c.title}</strong>{c.completed && <span className="challenge-badge-mini"><Icon name="trophy"/>Done</span>}</div>
    <p className="small">{valueLabel(c.metric, c.targetValue, units)} {METRIC_NOUN[c.metric] === 'distance' ? '' : `· ${METRIC_NOUN[c.metric]}`}{c.teamOnly ? ' · Team only' : ''}</p>
    {c.joined && <ProgressBar percent={c.completed ? 100 : pct} label={`${c.title} progress`}/>}
    <p className="small challenge-meta"><span>{whenLabel(c)}</span><span>{c.joined ? state : `${c.participantCount} joined`}</span></p>
  </Card></li>;
}

// Rendered inside Community > Challenges.
export function ChallengesList() {
  const { auth } = useAuth(), units = useUnits(), [tab, setTab] = useState('current');
  const load = useCallback(() => auth.api.request(`/api/challenges?status=${tab}`), [auth, tab]), data = useResource(load);
  const items = data.value?.challenges || [];
  return <div className="community-section">
    <Segmented label="Challenge list" options={[{ value: 'current', label: 'Open' }, { value: 'past', label: 'Finished' }]} value={tab} onChange={setTab}/>
    {data.phase === 'loading' && !data.value && <Skeleton shape="row" lines={3} label="Loading challenges…"/>}
    {data.phase === 'error' && !data.value && <ErrorState onRetry={data.reload}>{data.error}</ErrorState>}
    {data.phase === 'error' && data.value && <Banner tone="error" action="Retry" onAction={data.reload}>{data.error}</Banner>}
    {data.value && items.length === 0 && (tab === 'current'
      ? <EmptyState title="No open challenges">New challenges from the Territory team appear here. Check back soon.</EmptyState>
      : <EmptyState title="No finished challenges yet">Challenges you join show up here once they end.</EmptyState>)}
    {items.length > 0 && <ul className="challenge-list" aria-label={tab === 'current' ? 'Open challenges' : 'Finished challenges'}>{items.map(c => <ChallengeCard key={c.id} c={c} units={units}/>)}</ul>}
  </div>;
}

function Board({ id, challenge, units, version }) {
  const { auth } = useAuth(), [state, setState] = useState({ entries: [], total: 0, me: null, optedIn: true, phase: 'loading', error: '' }), [more, setMore] = useState(false);
  const fetchPage = useCallback(offset => auth.api.request(`/api/challenges/${id}/leaderboard?limit=20&offset=${offset}`), [auth, id]);
  const first = useCallback(() => {
    setState(s => ({ ...s, phase: 'loading', error: '' }));
    return fetchPage(0).then(b => setState({ entries: b.entries, total: b.total, me: b.me, optedIn: b.optedIn, phase: 'ready', error: '' }))
      .catch(e => setState(s => ({ ...s, phase: 'error', error: errText(e) })));
  }, [fetchPage]);
  useEffect(() => { first(); }, [first, version]);
  const showMore = async () => {
    setMore(true);
    try { const b = await fetchPage(state.entries.length); setState(s => ({ ...s, entries: [...s.entries, ...b.entries], total: b.total })); }
    catch (e) { setState(s => ({ ...s, error: errText(e) })); }
    finally { setMore(false); }
  };
  return <Section title="Leaderboard" aside={state.phase === 'ready' && state.total ? `${state.total} ranked` : undefined}>
    {state.phase === 'loading' && !state.entries.length && <Skeleton shape="row" lines={3} label="Loading leaderboard…"/>}
    {state.phase === 'error' && !state.entries.length && <ErrorState onRetry={first}>{state.error}</ErrorState>}
    {state.phase === 'ready' && !state.optedIn && <p className="small challenge-note">You are not on this leaderboard. <Link to="/you/privacy">Turn on “Appear on leaderboards”</Link> in Privacy to be ranked. Your own progress above stays private.</p>}
    {state.phase === 'ready' && state.entries.length === 0 && <EmptyState compact title="Nobody ranked yet">Runners who join and allow leaderboards appear here.</EmptyState>}
    {state.phase === 'ready' && state.me && <p className="small challenge-note">Your rank: #{state.me.rank} · {valueLabel(challenge.metric, state.me.value, units)}</p>}
    {state.entries.length > 0 && <ul className="person-list" aria-label="Challenge leaderboard">{state.entries.map(e => <li key={`${e.rank}-${e.id || e.displayName}-${e.value}-${e.isMe}`} className={`person-row${e.isMe ? ' is-me' : ''}`}>
      <span className="rank" aria-label={`Rank ${e.rank}`}>{e.rank}</span><Avatar id={e.avatarId || 0} color={e.avatarColor} size={40}/>
      <div className="person-name"><strong dir="auto">{e.isMe ? 'You' : e.displayName}</strong>{e.completed && <span className="small">Finished</span>}</div>
      <span className="challenge-value">{valueLabel(challenge.metric, e.value, units)}</span></li>)}</ul>}
    {state.error && state.entries.length > 0 && <p className="small" role="alert">{state.error}</p>}
    {state.entries.length < state.total && <Button variant="secondary" size="sm" loading={more} onClick={showMore}>Show more</Button>}
  </Section>;
}

export function ChallengeDetailPage() {
  const { id } = useParams(), { auth } = useAuth(), show = useToast(), online = useOnline(), units = useUnits();
  const [override, setOverride] = useState(null), [busy, setBusy] = useState(false), [version, setVersion] = useState(0);
  const load = useCallback(() => auth.api.request(`/api/challenges/${id}`), [auth, id]), data = useResource(load);
  const c = override || data.value?.challenge;
  const act = async verb => {
    if (busy) return; setBusy(true);
    try {
      const r = await auth.api.request(`/api/challenges/${id}/${verb}`, { method: 'POST', body: {} });
      setOverride(r.challenge); setVersion(v => v + 1);
      show?.(verb === 'join' ? (r.challenge.completed ? 'You joined and already reached the goal.' : 'You joined this challenge.') : 'You left this challenge.');
    } catch (e) {
      show?.(e?.code === 'CHALLENGE_ENDED' ? 'This challenge has ended.' : e?.code === 'ALREADY_COMPLETED' ? 'You already finished this challenge.' : errText(e));
      if (e?.code === 'CHALLENGE_ENDED' || e?.code === 'ALREADY_COMPLETED') { setOverride(null); data.reload(); }
    } finally { setBusy(false); }
  };
  if (!c) return <section className="community-page"><h1>Challenge</h1>
    {data.phase === 'loading' && <Skeleton lines={4} label="Loading challenge…"/>}
    {data.phase === 'error' && <ErrorState onRetry={data.reload}>{data.error}</ErrorState>}</section>;
  const pct = c.completed ? 100 : percentOf(c.progress, c.targetValue), ended = c.status === 'ENDED';
  return <section className="community-page challenge-detail">
    <h1 dir="auto">{c.title}</h1>
    <p className="small challenge-meta"><span>{whenLabel(c)}</span><span>{c.participantCount} {c.participantCount === 1 ? 'runner' : 'runners'}{c.teamOnly ? ` · ${c.teamName ? `Team ${c.teamName}` : 'Team only'}` : ''}</span></p>
    {!online && <Banner tone="error">You are offline. Joining needs a connection.</Banner>}
    {c.description && <p dir="auto" className="challenge-desc">{c.description}</p>}
    <Card className={`challenge-hero${c.completed ? ' is-complete' : ''}`}>
      {c.completed ? <div className="challenge-result" role="status"><span className="challenge-medal"><Icon name="trophy"/></span>
        <div><strong>Challenge complete</strong><p className="small">You reached {valueLabel(c.metric, c.targetValue, units)}{c.completedAt ? ` on ${new Date(c.completedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : ''}.</p></div></div>
        : <><p className="challenge-goal">Goal: {valueLabel(c.metric, c.targetValue, units)} {METRIC_NOUN[c.metric] === 'distance' ? '' : METRIC_NOUN[c.metric]}</p>
          {c.joined ? <><p className="challenge-progress"><strong>{valueLabel(c.metric, c.progress, units)}</strong> <span>of {valueLabel(c.metric, c.targetValue, units)}</span></p><ProgressBar percent={pct} label="Your progress"/>
            <p className="small">{ended ? `Ended at ${pct}% of the goal.` : `${pct}% done`}</p></>
            : <p className="small">{ended ? 'This challenge has ended.' : c.status === 'UPCOMING' ? 'Join now. Runs count from the start date.' : 'Join to track your progress. Valid runs since the start already count.'}</p>}</>}
      {c.completed && <ProgressBar percent={100} label="Your progress"/>}
      {!ended && !c.joined && <Button block loading={busy} disabled={!online} reason={!online ? 'Connect to join.' : undefined} onClick={() => act('join')}>Join challenge</Button>}
      {!ended && c.joined && !c.completed && <Button block variant="secondary" loading={busy} disabled={!online} onClick={() => act('leave')}>Leave challenge</Button>}
    </Card>
    <Board id={id} challenge={c} units={units} version={version}/>
  </section>;
}

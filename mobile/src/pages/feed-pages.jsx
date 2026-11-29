import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/context.jsx';
import { Avatar, Button, Card, CountUp, Dialog, EmptyState, ErrorState, ListRow, Section, Sheet, Skeleton, useToast } from '../ui/index.jsx';
import { KudosButton } from '../social/kudos.jsx';
const CommentsSheet = lazy(() => import('../social/comments.jsx').then(m => ({ default: m.CommentsSheet })));
const ReportSheet = lazy(() => import('../social/report.jsx').then(m => ({ default: m.ReportSheet })));
import { FeedSkeleton, RouteThumb } from '../social/route-thumb.jsx';
import { NO_SOCIAL, countLabel, errText } from '../social/shared.js';
import { BarChart, useUnits } from '../stats/pages.jsx';
import { distanceLabel, paceLabel, timeLabel } from '../runs/format.js';
import { Icon } from '../ui/icons.jsx';
import { useUnread } from '../notifications/unread.jsx';
import { useResource } from './use-resource.js';
import { HomeGoals } from '../goals/GoalRing.jsx';

const whenLabel = iso => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

const hexesWon = run => run.captured ? { big: `+${run.captured}`, unit: run.captured === 1 ? 'hex won' : 'hexes won' }
  : run.cells ? { big: String(run.cells), unit: run.cells === 1 ? 'hex refreshed' : 'hexes refreshed' } : null;

function CardMenu({ run, onClose }) {
  const show = useToast(), [dialog, setDialog] = useState(null), { auth } = useAuth();
  const block = async () => {
    try { await auth.api.request(`/api/users/${run.runner.id}/block`, { method: 'PUT' }); setDialog(null); onClose(true); show?.(`${run.runner.displayName} is blocked. Manage blocks in Privacy.`); }
    catch (e) { setDialog(null); show?.(errText(e)); }
  };
  return <>{!dialog && <Sheet title="Run options" onClose={() => onClose(false)}><div className="stack">
    <Button variant="secondary" block onClick={() => setDialog('report')}>Report this run</Button>
    <Button variant="destructive" block onClick={() => setDialog('block')}>Block {run.runner.displayName}</Button>
    <Button variant="ghost" block onClick={() => onClose(false)}>Cancel</Button></div></Sheet>}
    {dialog === 'report' && <Suspense fallback={null}><ReportSheet targetType="RUN" targetId={run.id} onClose={() => onClose(false)}/></Suspense>}
    {dialog === 'block' && <Dialog title={`Block ${run.runner.displayName}?`} onClose={() => setDialog(null)}>
      <p>You will no longer see each other’s runs, kudos or comments. Any follow between you ends. You can unblock in Privacy.</p>
      <Button variant="destructive" block onClick={block}>Block runner</Button><Button variant="secondary" block onClick={() => setDialog(null)}>Cancel</Button></Dialog>}</>;
}

// Feed card: route preview and hexes won lead, then who and when, the stats, and the reactions row.
// Reactions need a runner the viewer may open (id) and a run they do not own; otherwise counts only.
export function ActivityCard({ run, onHide }) {
  const { state } = useAuth(), me = state?.user?.id, own = !!run.runner.id && run.runner.id === me;
  const [social, setSocial] = useState(run.social || NO_SOCIAL), [comments, setComments] = useState(false), [menu, setMenu] = useState(false);
  const won = hexesWon(run), canReact = !!run.runner.id && !!run.id;
  return <article className="feed-post">
    <div className="feed-lead">
      <RouteThumb preview={run.routePreview}/>
      {won ? <p className="feed-hero"><b>{won.big}</b> <span>{won.unit}</span></p> : <p className="feed-hero feed-hero--quiet">No territory change</p>}
    </div>
    <header className="feed-post-head">
      <Avatar id={run.runner.avatarId} color={run.runner.avatarColor} size={44}/>
      <div className="feed-post-who"><strong dir="auto">{run.runner.displayName}</strong><span>{whenLabel(run.startedAt)}</span></div>
      {canReact && !own && <button type="button" className="ui-icon-button" aria-label={`More options for ${run.runner.displayName}’s run`} onClick={() => setMenu(true)}><span aria-hidden="true">⋯</span></button>}
    </header>
    {run.title && <h3 className="feed-title" dir="auto">{run.title}</h3>}
    <dl className="feed-stats">
      <div><dt>Distance</dt><dd>{distanceLabel(run.distanceM)}</dd></div>
      <div><dt>Pace</dt><dd>{paceLabel(run.distanceM, run.durationS)}</dd></div>
      <div><dt>Time</dt><dd>{timeLabel(run.durationS)}</dd></div>
    </dl>
    <div className="feed-reactions">
      <KudosButton runId={canReact ? run.id : null} social={social} own={own || !canReact} onChange={setSocial}/>
      {canReact ? <button type="button" className="social-action" onClick={() => setComments(true)} aria-label={`Comments, ${countLabel(social.commentCount, 'comment', 'comments')}`}><Icon name="comment"/><span aria-hidden="true">{social.commentCount}</span></button>
        : <span className="social-count"><Icon name="comment"/>{countLabel(social.commentCount, 'comment', 'comments')}</span>}
    </div>
    {comments && <Suspense fallback={null}><CommentsSheet runId={run.id} onClose={() => setComments(false)} onCount={n => setSocial(x => ({ ...x, commentCount: n }))}/></Suspense>}
    {menu && <CardMenu run={run} onClose={blocked => { setMenu(false); if (blocked) onHide?.(run); }}/>}
  </article>;
}

function Feed() {
  const { auth } = useAuth(), [extra, setExtra] = useState({ runs: [], cursor: undefined, busy: false, error: '' }), [hidden, setHidden] = useState([]);
  const load = useCallback(() => auth.api.request('/api/community/feed?limit=10'), [auth]);
  const data = useResource(load);
  if (data.phase === 'loading' && !data.value) return <FeedSkeleton/>;
  if (data.phase === 'error' && !data.value) return <ErrorState onRetry={data.reload}>{data.error}</ErrorState>;
  const runs = [...(data.value.runs || []), ...extra.runs].filter(r => !hidden.includes(r.runner.id) || !r.runner.id), cursor = extra.cursor === undefined ? data.value.nextCursor : extra.cursor;
  const more = async () => {
    setExtra(e => ({ ...e, busy: true, error: '' }));
    try { const r = await auth.api.request(`/api/community/feed?limit=10&cursor=${encodeURIComponent(cursor)}`); setExtra(e => ({ runs: [...e.runs, ...r.runs], cursor: r.nextCursor, busy: false, error: '' })); }
    catch (error) { setExtra(e => ({ ...e, busy: false, error: error?.message || 'Could not load more.' })); }
  };
  if (!runs.length) return <EmptyState title="Your feed is quiet" action={<Button to="/community" variant="secondary">Find runners to follow</Button>}>Validated runs from people you follow show up here. Only runners with a public or followers-only profile appear.</EmptyState>;
  return <>{runs.map(r => <ActivityCard key={r.id} run={r} onHide={x => setHidden(h => [...h, x.runner.id])}/>)}
    {extra.error && <p role="alert" className="form-error">{extra.error}</p>}
    {cursor && <Button variant="secondary" block loading={extra.busy} onClick={more}>Load more</Button>}</>;
}

const greeting = (d = new Date()) => { const h = d.getHours(); return h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
const localDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function todayStatus(streak, now = new Date()) {
  if (!streak) return '';
  const ran = streak.lastRunOn && String(streak.lastRunOn).slice(0, 10) === localDay(now);
  if (ran) return streak.current > 1 ? `You ran today. ${streak.current}-day streak.` : 'You ran today. Nice work.';
  return streak.current > 0 ? `Run today to keep your ${streak.current}-day streak.` : 'No run yet today.';
}

// Territory numbers inside the hero. One big figure (hexes held), two supporting ones.
function HeroTerritory() {
  const { auth } = useAuth(), load = useCallback(() => auth.api.request('/api/territory/me?limit=200'), [auth]), data = useResource(load), v = data.value;
  if (data.phase === 'loading' && !v) return <Skeleton shape="stat" lines={2} label="Loading your territory…"/>;
  if (data.phase === 'error' && !v) return <ErrorState onRetry={data.reload} label="Try again">{data.error}</ErrorState>;
  if (!v.count || !Array.isArray(v.hexes)) return <EmptyState compact title="No territory yet">Every area you run through becomes yours until someone takes it.</EmptyState>;
  const weekAgo = Date.now() - 7 * 86400000, complete = !v.nextCursor;
  const gained = complete ? v.hexes.filter(h => +new Date(h.claimedAt) >= weekAgo).length : null;
  const cooling = complete ? v.hexes.filter(h => h.onCooldown).length : null;
  return <dl className="home-hero-stats" aria-label="Territory snapshot">
    <div className="home-hero-main"><dt>Hexes held</dt><dd><CountUp value={v.count}/></dd></div>
    {gained !== null && <div><dt>Gained this week</dt><dd>{gained > 0 ? `+${gained}` : '0'}</dd></div>}
    {cooling !== null && <div><dt>Protected now</dt><dd>{cooling}</dd></div>}
  </dl>;
}

// Home hero: today's status, the territory figure and the one primary action.
function HomeHero({ status }) {
  return <Card className="home-hero" aria-labelledby="home-hero-title">
    <h2 id="home-hero-title" className="sr-only">Your territory</h2>
    {status && <p className="home-hero-status">{status}</p>}
    <HeroTerritory/>
    <div className="home-hero-actions"><Button to="/run" block>Start run</Button><Button to="/map" variant="ghost" block>Open territory map</Button></div>
  </Card>;
}

function WeekChart({ onStatus }) {
  const { auth } = useAuth(), units = useUnits(), load = useCallback(() => auth.api.request('/api/me/stats/overview?range=week'), [auth]), data = useResource(load), v = data.value;
  useEffect(() => { if (v?.streak) onStatus(v.streak); }, [v, onStatus]);
  const hasRuns = Boolean(v?.totals?.runs && Array.isArray(v.series));
  return <Section plain title="This week" aside={hasRuns ? `${distanceLabel(v.totals.distanceM, units)} in ${v.totals.runs} ${v.totals.runs === 1 ? 'run' : 'runs'}` : undefined}>
    {data.phase === 'loading' && !v ? <Skeleton shape="card" label="Loading this week…"/>
      : data.phase === 'error' && !v ? <ErrorState onRetry={data.reload} label="Try again">{data.error}</ErrorState>
        : !hasRuns ? <EmptyState compact title="No runs this week">Your distance for the last 7 days shows up here after a valid run.</EmptyState>
          : <BarChart series={v.series} bucket={v.bucket} units={units}/>}
  </Section>;
}

export function HomePage() {
  const { state } = useAuth(), unread = useUnread().count, [streak, setStreak] = useState(null), onStatus = useCallback(s => setStreak(s), []);
  return <section className="home-page">
    <div className="home-top">
      <div><p className="eyebrow">{greeting()}</p><h1><bdi>{state.user.displayName}</bdi></h1></div>
      <div className="home-actions">
        <Link className="home-bell" to="/notifications" aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}><Icon name="bell"/>{unread > 0 && <span className="tab-badge" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}</Link>
        <Link className="home-avatar" to="/you" aria-label="Open your profile"><Avatar id={state.user.avatarId || 0} color={state.user.avatarColor} size={40}/></Link>
      </div>
    </div>
    <HomeHero status={todayStatus(streak)}/>
    <HomeGoals/>
    <WeekChart onStatus={onStatus}/>
    <Section className="home-recap"><ListRow to="/recap" icon="share" label="Your recap" subtitle="Week and year, ready to share"/></Section>
    <Section plain title="From runners you follow"><Feed/></Section>
  </section>;
}

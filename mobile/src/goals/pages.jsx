import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/context.jsx';
import { ActionBar, Banner, Button, Dialog, EmptyState, ErrorState, Hero, Icon, Section, SegmentedControl, Sheet, Skeleton, TextField, useToast } from '../ui/index.jsx';
import { haptic } from '../ui/haptics.js';
import { useUnits } from '../stats/pages.jsx';
import { errText, useOnline } from '../social/shared.js';
import { GoalRing } from './GoalRing.jsx';
import { METRIC_OPTIONS, PERIOD_OPTIONS, celebrationKey, featuredGoal, goalName, goalPercent, goalSummary, goalWhen, markCelebrated, parseTarget, progressText, sortGoals, suggestedGoal, suggestionLabel, targetLabel, wasCelebrated } from './format.js';
import { useGoals } from './use-goals.js';
import './goals.css';

const duplicateText = (metric, period) => `You already have a ${goalName({ metric, period }).toLowerCase()} goal. Archive it first, or pick another week, month or year.`;

function GoalForm({ units, existing, draft, onSave, onClose }) {
  const [metric, setMetric] = useState(draft?.metric || 'DISTANCE'), [period, setPeriod] = useState(draft?.period || 'WEEK'), [text, setText] = useState(draft?.text || ''), [error, setError] = useState('');
  const submit = event => {
    event.preventDefault();
    const parsed = parseTarget(metric, text, units);
    if (parsed.error) { setError(parsed.error); return; }
    if (existing.some(g => g.metric === metric && g.period === period)) { setError(duplicateText(metric, period)); return; }
    onSave({ metric, period, targetValue: parsed.value, text });
  };
  return <form className="goal-form" onSubmit={submit} noValidate>
    <SegmentedControl label="What to track" options={METRIC_OPTIONS} value={metric} onChange={v => { setMetric(v); setError(''); }}/>
    <SegmentedControl label="How often" options={PERIOD_OPTIONS} value={period} onChange={v => { setPeriod(v); setError(''); }}/>
    <TextField label={targetLabel(metric, units)} inputMode={metric === 'DISTANCE' ? 'decimal' : 'numeric'} autoComplete="off" value={text} error={error}
      onChange={event => { setText(event.target.value); setError(''); }} help={metric === 'HEXES' ? 'Distinct cells you capture or refresh with valid runs.' : 'Only valid runs count.'} data-autofocus/>
    <div className="goal-form-actions"><Button type="submit">Save goal</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></div>
  </form>;
}

function Celebration({ goal, units, onDone }) {
  useEffect(() => { haptic('success'); }, []);
  return <div className="goal-celebration" role="status">
    <span className="goal-medal"><Icon name="trophy"/></span>
    <div><strong>Goal reached</strong><p className="small">{goalName(goal)}: {progressText(goal, units)}. Well run.</p></div>
    <Button variant="secondary" size="sm" className="goal-touch" onClick={onDone}>Nice</Button>
  </div>;
}

function GoalCard({ goal, units, online, onArchive }) {
  return <li className={`ui-card goal-card${goal.pending ? ' is-pending' : ''}`} aria-busy={goal.pending || undefined}>
    <GoalRing goal={goal} size={64} label={`${goalName(goal)} progress`}/>
    <div className="goal-card-text"><strong>{goalName(goal)}</strong><span className="small">{progressText(goal, units)} {goalWhen(goal)}</span>
      {goal.completed && <span className="goal-done small"><Icon name="check"/>Reached</span>}</div>
    <Button variant="ghost" size="sm" className="goal-touch goal-archive" disabled={goal.pending || !online} aria-label={`Archive ${goalName(goal).toLowerCase()} goal`} onClick={() => onArchive(goal)}><Icon name="close"/></Button>
  </li>;
}

export function GoalsPage() {
  const { auth } = useAuth(), show = useToast(), online = useOnline(), units = useUnits(), goals = useGoals();
  const { items, setItems } = goals;
  const [sheet, setSheet] = useState(null), [confirm, setConfirm] = useState(null), [failed, setFailed] = useState(null), [seen, setSeen] = useState(0), temp = useRef(0);
  const celebrate = items?.find(g => g.completed && !g.pending && !wasCelebrated(celebrationKey(g))) || null;
  const done = () => { if (celebrate) { markCelebrated(celebrationKey(celebrate)); setSeen(n => n + 1); } };

  async function create(input) {
    const body = { metric: input.metric, period: input.period, targetValue: input.targetValue }, id = `tmp-${++temp.current}`;
    setSheet(null); setFailed(null);
    setItems(old => sortGoals([...(old || []), { id, ...body, progress: 0, completed: false, pending: true }]));
    try {
      const r = await auth.api.request('/api/me/goals', { method: 'POST', body });
      setItems(old => sortGoals((old || []).map(g => (g.id === id ? r.goal : g))));
      show?.('Goal saved.');
    } catch (e) {
      setItems(old => (old || []).filter(g => g.id !== id));
      if (e?.code === 'GOAL_EXISTS') { goals.reload(); setFailed({ draft: input, message: duplicateText(body.metric, body.period) }); }
      else setFailed({ draft: input, message: errText(e) });
    }
  }
  async function archive(goal) {
    setConfirm(null); setItems(old => (old || []).filter(g => g.id !== goal.id));
    try { await auth.api.request(`/api/me/goals/${goal.id}/archive`, { method: 'POST', body: {} }); show?.('Goal archived.'); }
    catch (e) {
      if (e?.code === 'NOT_FOUND') { show?.('Goal archived.'); return; }
      setItems(old => sortGoals([...(old || []), goal])); show?.(`Could not archive that goal. ${errText(e)}`);
    }
  }
  const suggestion = suggestedGoal(units), featured = items?.length ? featuredGoal(items) : null;
  return <><section className="goals-page" data-seen={seen}>
    <Hero title="Goals" tone="accent" large={!featured} value={featured ? (featured.completed ? 100 : goalPercent(featured)) : undefined} unit={featured ? '%' : undefined} count
      label={featured ? `${goalName(featured)}: ${progressText(featured, units)} ${goalWhen(featured)}` : undefined}/>
    {!online && <Banner tone="offline">You are offline. You can look at your goals, but not change them.</Banner>}
    {failed && <Banner tone="error" action="Try again" onAction={() => { setSheet({ draft: failed.draft }); setFailed(null); }} onDismiss={() => setFailed(null)}>{`Your goal was not saved. ${failed.message}`}</Banner>}
    {celebrate && <Celebration key={celebrationKey(celebrate)} goal={celebrate} units={units} onDone={done}/>}
    {!items && goals.phase === 'loading' && <Skeleton shape="row" lines={3} label="Loading goals…"/>}
    {!items && goals.phase === 'error' && <ErrorState onRetry={goals.reload}>{goals.error}</ErrorState>}
    {items && items.length > 0 && <Section plain title="Active goals"><ul className="goal-list" aria-label="Active goals">{items.map(g => <GoalCard key={g.id} goal={g} units={units} online={online} onArchive={setConfirm}/>)}</ul>
      <p className="small goal-note">Progress comes from valid runs and resets each week, month or year.</p></Section>}
    {items && items.length === 0 && <EmptyState art="goals" title="Set your first goal">A small goal you can hit is the best start. Most runners begin with {suggestionLabel(units)}.</EmptyState>}
    {sheet && <Sheet title="New goal" onClose={() => setSheet(null)}><GoalForm units={units} existing={items || []} draft={sheet.draft} onSave={create} onClose={() => setSheet(null)}/></Sheet>}
    {confirm && <Dialog title="Archive this goal?" onClose={() => setConfirm(null)}><p>{goalSummary(confirm, units)} It stops showing up here. You can set it again any time.</p>
      <div className="goal-form-actions"><Button variant="danger" onClick={() => archive(confirm)}>Archive goal</Button><Button variant="ghost" onClick={() => setConfirm(null)}>Keep goal</Button></div></Dialog>}
  </section>
  {items && <ActionBar note={!online ? 'Connect to change your goals.' : undefined}>{items.length === 0
    ? <><Button variant="secondary" disabled={!online} onClick={() => setSheet({})}>Choose my own</Button><Button disabled={!online} onClick={() => create(suggestion)}>Set {suggestionLabel(units)}</Button></>
    : <Button disabled={!online} onClick={() => setSheet({})}><Icon name="target"/>New goal</Button>}</ActionBar>}</>;
}

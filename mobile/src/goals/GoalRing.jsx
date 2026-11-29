import { Link } from 'react-router';
import { CountUp, Icon, ListRow, Skeleton } from '../ui/index.jsx';
import { useUnits } from '../stats/pages.jsx';
import { featuredGoal, goalName, goalPercent, goalSummary, goalWhen, progressText } from './format.js';
import { useGoals } from './use-goals.js';
import './goals.css';

// Progress ring. Name and numbers live in `label` (role=progressbar); the centre is decorative.
export function GoalRing({ goal, size = 64, label }) {
  const pct = goalPercent(goal), r = 20, c = 2 * Math.PI * r;
  return <div className={`goal-ring${goal.completed ? ' is-complete' : ''}`} style={{ width: size, height: size }}
    role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={goal.completed ? 100 : pct}>
    <svg viewBox="0 0 48 48" aria-hidden="true"><circle className="goal-ring-track" cx="24" cy="24" r={r}/>
      <circle className="goal-ring-fill" cx="24" cy="24" r={r} strokeDasharray={c} strokeDashoffset={c * (1 - (goal.completed ? 100 : pct) / 100)} transform="rotate(-90 24 24)"/></svg>
    <span className="goal-ring-centre" aria-hidden="true">{goal.completed ? <Icon name="check"/> : <><CountUp value={pct}/><small>%</small></>}</span>
  </div>;
}

// Home: one calm card under the Start hero. Never a primary button (the hero owns that).
export function HomeGoals() {
  const units = useUnits(), goals = useGoals(), list = goals.items;
  if (!list && goals.phase === 'loading') return <Skeleton shape="row" lines={1} label="Loading goals…"/>;
  if (!list) return <div className="goal-home-note" role="alert"><span>{goals.error || 'Goals could not load.'}</span><button type="button" onClick={goals.reload}>Try again</button></div>;
  if (list.length === 0) return <ListRow to="/goals" icon="target" label="Set a running goal" subtitle="Weekly, monthly or yearly"/>;
  const g = featuredGoal(list), more = list.length - 1;
  return <Link className="ui-card ui-card--tap goal-home" to="/goals" aria-label={`${goalSummary(g, units)} ${more > 0 ? `${more} more ${more === 1 ? 'goal' : 'goals'}. ` : ''}Open goals.`}>
    <GoalRing goal={g} label={`${goalName(g)} progress`}/>
    <span className="goal-home-text"><strong>{goalName(g)}</strong><span className="small">{progressText(g, units)} {goalWhen(g)}</span>
      {more > 0 && <span className="small goal-more">+{more} more {more === 1 ? 'goal' : 'goals'}</span>}</span>
    <Icon name="chevron"/>
  </Link>;
}

import { Link } from 'react-router';
import { CountUp, Icon, ListRow, Progress, Skeleton } from '../ui/index.jsx';
import { useUnits } from '../stats/pages.jsx';
import { featuredGoal, goalName, goalPercent, goalSummary, goalWhen, progressText } from './format.js';
import { useGoals } from './use-goals.js';
import './goals.css';

// Goal progress on the shared Progress ring. Name and numbers live in `label`; the centre is decorative.
export function GoalRing({ goal, size = 64, label }) {
  const pct = goal.completed ? 100 : goalPercent(goal);
  return <Progress variant="ring" className={`goal-ring${goal.completed ? ' is-complete' : ''}`} size={size} value={pct} label={label}>
    {goal.completed ? <Icon name="check"/> : <><CountUp value={pct}/><small>%</small></>}
  </Progress>;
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

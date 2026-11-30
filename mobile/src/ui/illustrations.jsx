import { paths } from './icons.jsx';

// Empty-state illustrations: flat 2-colour line art on a 120 grid. Every one shares the same pine hex plate
// and two small satellite hexes; the motif reuses an icon path scaled 2.5x (so the path data ships once), and
// one short pine accent makes it specific. Pine = currentColor (--accent); the second colour is --illo-2
// (Cream in dark, Clay in light). Decorative only: aria-hidden, no text, so contrast rules do not apply.
const hex = (x, y, r) => `M${x} ${y - r}l${r * .866} ${r / 2}v${r}l${-r * .866} ${r / 2}l${-r * .866} ${-r / 2}v${-r}Z`;
const PLATE = 'M60 16 98 38v44l-38 22-38-22V38Z', SATS = hex(104, 18, 8) + hex(15, 101, 6), PLUS = 'M102 91v14m-7-7h14';
// name: [icon path name (or raw motif path), pine accent path]
export const ART = {
  runs: ['route', 'M75 40V26l10 4-10 4'],
  friends: ['users', PLUS],
  teams: [hex(47, 52, 12) + hex(73, 52, 12), hex(60, 74, 12)],
  goals: ['target', 'M84 36 63 57m0-9v9h9'],
  gear: ['shoe', 'M4 58h12m-8 8h10'],
  challenges: ['trophy', PLUS],
  notifications: ['bell', 'm96 98 5 5 9-9'],
  records: ['medal', PLUS],
  history: ['filter', 'm97 93 10 10m0-10-10 10'],
  search: ['search', 'M52 52a4.5 4.5 0 1 1 6.5 4c-1.6.8-2.2 1.8-2.2 3.4M56.3 64v.5'],
  offline: ['cloud', 'm32 32 56 56'],
};
export function Illustration({ name, size = 96 }) {
  const [motif, accent] = ART[name] || ART.runs, icon = paths[motif];
  return <svg className="ui-illo" data-illo={name} viewBox="0 0 120 120" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d={PLATE + accent}/><g className="ui-illo-2"><path d={SATS}/><path d={icon || motif} {...icon && { transform: 'translate(30 30) scale(2.5)', strokeWidth: 1 }}/></g></svg>;
}
// One component per illustration, for direct use outside EmptyState.
const make = name => function Art(props) { return <Illustration name={name} {...props}/>; };
export const NoRunsArt = make('runs'), NoFriendsArt = make('friends'), NoTeamsArt = make('teams'), NoGoalsArt = make('goals'),
  NoGearArt = make('gear'), NoChallengesArt = make('challenges'), NoNotificationsArt = make('notifications'), NoRecordsArt = make('records'),
  NoHistoryArt = make('history'), NoResultsArt = make('search'), OfflineArt = make('offline');

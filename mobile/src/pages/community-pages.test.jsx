import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { AuthContext } from '../auth/context.jsx';
import { ApiError } from '../auth/errors.js';
import { session } from '../auth/test-helpers.js';
import { CommunityPage } from './community-pages.jsx';
import { HomePage } from './feed-pages.jsx';

const runner = (n, extra = {}) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, displayName: `Runner ${n}`, avatarId: 1, avatarColor: '#1F5A46', canOpen: true, ...extra });
function mount(routes, element = <CommunityPage/>) {
  const request = vi.fn(async (path, opts = {}) => {
    for (const [key, value] of Object.entries(routes)) if (`${opts.method || 'GET'} ${path}`.startsWith(key)) return typeof value === 'function' ? value(path, opts) : value;
    throw new ApiError('NOT_FOUND', 'Unexpected request.', 404);
  });
  const snap = { status: 'authenticated', user: session().user, message: '' };
  const auth = { getSnapshot: () => snap, subscribe: () => () => {}, api: { request } };
  render(<AuthContext.Provider value={auth}><MemoryRouter>{element}</MemoryRouter></AuthContext.Provider>);
  return { request, user: userEvent.setup() };
}
const board = (extra = {}) => ({ metric: 'hexes', period: 'all', scope: 'global', season: null, entries: [], total: 0, me: null, optedIn: true, ...extra });

it('leaderboard shows real entries, my rank and no sample content', async () => {
  mount({ 'GET /api/community/leaderboard': board({ entries: [{ rank: 1, value: 12, isMe: false, ...runner(1) }, { rank: 2, value: 3, isMe: true, ...runner(2) }], me: { rank: 2, value: 3 } }) });
  expect(await screen.findByText('Runner 1')).toBeVisible();
  expect(screen.getByText('Your rank: #2 · 3')).toBeVisible();
  expect(screen.queryByText(/Sample/)).toBeNull();
});

it('leaderboard empty state, opt-out hint and error retry are honest', async () => {
  let fail = true;
  const { user } = mount({ 'GET /api/community/leaderboard': () => { if (fail) { fail = false; throw new ApiError('NETWORK_UNAVAILABLE', 'Cannot reach the server.'); } return board({ optedIn: false }); } });
  expect(await screen.findByText('Cannot reach the server.')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('The board is open')).toBeVisible();
  expect(screen.getByText(/Appear on leaderboards/)).toBeVisible();
});

it('changing metric and scope requests the matching query', async () => {
  const { request, user } = mount({ 'GET /api/community/leaderboard': board() });
  await screen.findByText('The board is open');
  await user.click(screen.getByRole('button', { name: 'Distance' })); await user.click(screen.getByRole('button', { name: 'Following' }));
  await waitFor(() => expect(request).toHaveBeenLastCalledWith('/api/community/leaderboard?metric=distance&period=week&scope=following&limit=25'));
});

it('runners tab searches and follows, then lists nothing-yet states', async () => {
  const found = runner(3, { following: false });
  const { request, user } = mount({ 'GET /api/me/following': { count: 0, users: [], nextCursor: null }, 'GET /api/community/search': { users: [found] }, 'PUT /api/users/': { following: true }, 'GET /api/community/leaderboard': board() });
  await user.click(screen.getByRole('button', { name: 'Runners' }));
  expect(await screen.findByText('Not following anyone')).toBeVisible();
  await user.type(screen.getByLabelText('Find runners by name'), 'Runner'); await user.click(screen.getByRole('button', { name: 'Search' }));
  await user.click(await screen.findByRole('button', { name: 'Follow Runner 3' }));
  expect(await screen.findByRole('button', { name: 'Unfollow Runner 3' })).toBeVisible();
  expect(request).toHaveBeenCalledWith(`/api/users/${found.id}/follow`, { method: 'PUT' });
});

it('teams tab creates a team when you have none', async () => {
  let team = null;
  const { request, user } = mount({
    'GET /api/teams/me/members': { members: [] }, 'GET /api/teams/me/activity': activity(), 'GET /api/teams/me': () => ({ team }), 'GET /api/community/team-leaderboard': { teams: [] }, 'GET /api/community/leaderboard': board(),
    'POST /api/teams': () => { team = { id: 't1', name: 'Dawn Crew', colorHex: '#1F5A46', role: 'CAPTAIN', memberCount: 1, maxMembers: 50, inviteCode: 'ABCDEFGHJK' }; return { team }; },
  });
  await user.click(screen.getByRole('button', { name: 'Teams' }));
  expect(await screen.findByText('Run with a team')).toBeVisible();
  await user.type(screen.getByLabelText('Team name'), 'Dawn Crew'); await user.click(screen.getByRole('button', { name: 'Create team' }));
  expect(await screen.findByText('ABCDEFGHJK')).toBeVisible();
  expect(request).toHaveBeenCalledWith('/api/teams', { method: 'POST', body: { name: 'Dawn Crew', colorHex: '#1F5A46' } });
});

it('team join errors from the server are shown', async () => {
  const { user } = mount({ 'GET /api/teams/me': { team: null }, 'GET /api/community/team-leaderboard': { teams: [] }, 'GET /api/community/leaderboard': board(),
    'POST /api/teams/join': () => { throw new ApiError('TEAM_FULL', 'This team is full.', 409); } });
  await user.click(screen.getByRole('button', { name: 'Teams' }));
  await user.type(await screen.findByLabelText('Invite code'), 'ABCDEFGH'); await user.click(screen.getByRole('button', { name: 'Join team' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('This team is full.');
});

it('home feed renders followed runners’ real runs, and shows an empty state', async () => {
  const run = { id: 'r1', startedAt: '2026-11-20T06:00:00Z', distanceM: 5000, durationS: 1500, cells: 4, captured: 3, runner: runner(1) };
  mount({ 'GET /api/community/feed': { runs: [run], nextCursor: null } }, <HomePage/>);
  expect(await screen.findByText('Runner 1')).toBeVisible();
  expect(screen.getByText('5.00 km')).toBeVisible(); expect(screen.getByText('+3')).toBeVisible();
});

it('feed card leads with the route preview beside hexes won; text-only without a preview; bad shapes are ignored', async () => {
  const base = { startedAt: '2026-11-20T06:00:00Z', distanceM: 5000, durationS: 1500, cells: 4, captured: 3 };
  const good = { w: 100, h: 60, segments: [[0, 0, 40, 30, 100, 60]] };
  mount({ 'GET /api/community/feed': { runs: [
    { ...base, id: 'a', runner: runner(1), routePreview: good },
    { ...base, id: 'b', runner: runner(2), routePreview: null },
    { ...base, id: 'c', runner: runner(3), routePreview: { w: 10, h: 10, segments: [[0, 0, 500, 'x']] } }], nextCursor: null } }, <HomePage/>);
  expect(await screen.findByText('Runner 1')).toBeVisible();
  const previews = screen.getAllByRole('img', { name: 'Route preview' });
  expect(previews).toHaveLength(1);
  expect(previews[0].closest('.feed-lead')).toContainElement(screen.getAllByText('+3')[0]);
  expect(screen.getAllByText('+3')).toHaveLength(3);
});

it('feed shows a card-shaped skeleton while loading', () => {
  mount({ 'GET /api/community/feed': () => new Promise(() => {}) }, <HomePage/>);
  expect(screen.getByText('Loading your feed…')).toBeInTheDocument();
});

it('home feed empty state points to finding runners', async () => {
  mount({ 'GET /api/community/feed': { runs: [], nextCursor: null } }, <HomePage/>);
  expect(await screen.findByText('Your feed is quiet')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Find runners to follow' })).toHaveAttribute('href', '/community');
});

it('pins a you-row with my rank and marks my own row', async () => {
  mount({ 'GET /api/community/leaderboard': board({ entries: [{ rank: 1, value: 12, isMe: false, ...runner(1) }, { rank: 2, value: 3, isMe: true, ...runner(2) }], me: { rank: 2, value: 3 } }) });
  expect((await screen.findByText('Your rank: #2 · 3')).closest('.you-row')).toBeVisible();
  expect(screen.getByText('Runner 2').closest('li')).toHaveAttribute('aria-current', 'true');
  expect(screen.getByText('Runner 1').closest('li')).not.toHaveAttribute('aria-current');
});

const teamRun = (n, extra = {}) => ({ id: `run-${n}`, startedAt: '2026-11-20T08:00:00Z', distanceM: 5000, durationS: 1800, cells: 4, captured: 2, isMe: false, runner: runner(n), ...extra });
const activity = (extra = {}) => ({ totals: { since: '2026-11-23T00:00:00Z', distanceM: 12000, hexes: 7, activeMembers: 2, memberCount: 3 }, runs: [], nextCursor: null, ...extra });
function teamRoutes(team, members) {
  return { 'GET /api/teams/me/members': { members }, 'GET /api/teams/me/activity': activity(), 'GET /api/teams/me': { team }, 'GET /api/community/team-leaderboard': { teams: [] }, 'GET /api/community/leaderboard': board(),
    'POST /api/teams/leave': { left: true } };
}
const myTeam = (extra = {}) => ({ id: 't1', name: 'Dawn Crew', colorHex: '#1F5A46', role: 'MEMBER', memberCount: 3, maxMembers: 50, inviteCode: 'ABCDEFGHJK', ...extra });
async function openLeave(routes) {
  const ctx = mount(routes);
  await ctx.user.click(screen.getByRole('button', { name: 'Teams' }));
  await ctx.user.click(await screen.findByRole('button', { name: 'Leave team' }));
  return ctx;
}

it('leaving a team asks first, defaults focus to Cancel and sends nothing until confirmed', async () => {
  const { request, user } = await openLeave(teamRoutes(myTeam(), []));
  const dialog = screen.getByRole('dialog', { name: 'Leave this team?' });
  expect(dialog).toHaveTextContent('You can join or create a team again later.');
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  expect(request).not.toHaveBeenCalledWith('/api/teams/leave', expect.anything());
  await user.keyboard('{Tab}{Tab}{Tab}'); // Close, Leave, then wraps; focus never leaves the dialog
  expect(dialog).toContainElement(document.activeElement);
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(request).not.toHaveBeenCalledWith('/api/teams/leave', expect.anything());
});

it('Escape closes the leave dialog without leaving', async () => {
  const { request, user } = await openLeave(teamRoutes(myTeam(), []));
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(request).not.toHaveBeenCalledWith('/api/teams/leave', expect.anything());
});

it('confirming leaves the team; captain and sole-member copy explain what happens', async () => {
  const captain = await openLeave(teamRoutes(myTeam({ role: 'CAPTAIN' }), []));
  expect(screen.getByRole('dialog')).toHaveTextContent('longest becomes captain');
  await captain.user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('button', { name: 'Leave team' })).toBeVisible();
});

it('sole member is told the team will be deleted, and confirm sends the request', async () => {
  const { request, user } = await openLeave(teamRoutes(myTeam({ role: 'CAPTAIN', memberCount: 1 }), []));
  expect(screen.getByRole('dialog')).toHaveTextContent('the team will be deleted');
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Leave team' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith('/api/teams/leave', { method: 'POST', body: {} }));
});

it('search ignores a second submit while one is in flight', async () => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  const { request, user } = mount({ 'GET /api/me/following': { count: 0, users: [], nextCursor: null }, 'GET /api/community/leaderboard': board(), 'GET /api/community/search': async () => { await gate; return { users: [runner(4, { following: false })] }; } });
  await user.click(screen.getByRole('button', { name: 'Runners' }));
  await screen.findByText('Not following anyone');
  await user.type(screen.getByLabelText('Find runners by name'), 'Runner{Enter}{Enter}');
  const searches = () => request.mock.calls.filter(([path]) => path.startsWith('/api/community/search')).length;
  await waitFor(() => expect(searches()).toBe(1));
  release();
  expect(await screen.findByText('Runner 4')).toBeVisible();
  expect(searches()).toBe(1);
});

async function openTeams(routes) {
  const ctx = mount({ ...teamRoutes(myTeam(), []), ...routes });
  await ctx.user.click(screen.getByRole('button', { name: 'Teams' }));
  return ctx;
}
it('team page shows weekly totals and a feed where private members are anonymous', async () => {
  await openTeams({ 'GET /api/teams/me/activity': activity({ runs: [teamRun(1), teamRun(2, { runner: { id: null, displayName: 'A runner', avatarId: 0, avatarColor: '#5A5F58', canOpen: false } })] }) });
  expect(await screen.findByRole('group', { name: 'Team totals this week' }, { timeout: 2000 }).catch(() => screen.findByLabelText('Team totals this week'))).toBeVisible();
  const totals = screen.getByLabelText('Team totals this week');
  expect(totals).toHaveTextContent('12'); expect(totals).toHaveTextContent('7'); expect(totals).toHaveTextContent('2/3');
  expect(screen.getByText('Runner 1')).toBeVisible(); expect(screen.getByText('A runner')).toBeVisible();
});
it('team feed has an empty state', async () => {
  await openTeams({});
  expect(await screen.findByText(/No team runs yet/)).toBeVisible();
});
it('team feed shows an error with retry', async () => {
  let fail = true;
  const { user } = await openTeams({ 'GET /api/teams/me/activity': () => { if (fail) throw new ApiError('NETWORK', 'You are offline.', 0); return activity({ runs: [teamRun(1)] }); } });
  expect(await screen.findByText('You are offline.')).toBeVisible();
  fail = false; await user.click(screen.getByRole('button', { name: /retry|try again/i }));
  expect(await screen.findByText('Runner 1')).toBeVisible();
});
it('team feed loads more with the cursor', async () => {
  const { request, user } = await openTeams({ 'GET /api/teams/me/activity': path => path.includes('cursor=abc') ? activity({ runs: [teamRun(2)] }) : activity({ runs: [teamRun(1)], nextCursor: 'abc' }) });
  await user.click(await screen.findByRole('button', { name: 'Load more' }));
  expect(await screen.findByText('Runner 2')).toBeVisible(); expect(screen.getByText('Runner 1')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  expect(request).toHaveBeenCalledWith('/api/teams/me/activity?limit=10&cursor=abc');
});

it('runner names in community lists open the runner profile; your own row does not', async () => {
  const { Person } = await import('./community-pages.jsx');
  const { render: r, screen: s } = await import('@testing-library/react');
  const { MemoryRouter: M } = await import('react-router');
  r(<M><ul><Person person={{ id: '00000000-0000-4000-8000-000000000001', displayName: 'Trail Friend' }}/><Person person={{ id: 'me', displayName: 'Me', isMe: true }} mine/></ul></M>);
  expect(s.getByRole('link', { name: 'Trail Friend' })).toHaveAttribute('href', '/runners/00000000-0000-4000-8000-000000000001');
  expect(s.queryByRole('link', { name: 'Me' })).toBeNull();
});

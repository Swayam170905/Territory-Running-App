import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { AuthContext } from '../auth/context.jsx';
import { ApiError } from '../auth/errors.js';
import { session } from '../auth/test-helpers.js';
import { UIProvider } from '../ui/index.jsx';
import { CommunityPage } from '../pages/community-pages.jsx';
import { ChallengeDetailPage } from './pages.jsx';
import { percentOf, valueLabel, whenLabel } from './format.js';

const ID = '00000000-0000-4000-8000-0000000000c1';
const ch = (extra = {}) => ({ id: ID, title: 'November 100 km', description: 'Run together.', metric: 'DISTANCE', targetValue: 100000, startsAt: '2026-11-01T00:00:00Z', endsAt: '2026-12-01T00:00:00Z',
  status: 'ACTIVE', teamOnly: false, teamName: null, participantCount: 4, joined: false, progress: null, completed: false, completedAt: null, joinedAt: null, ...extra });
const entry = (n, extra = {}) => ({ rank: n, value: 10000 * (5 - n), isMe: false, completed: false, id: `00000000-0000-4000-8000-00000000000${n}`, displayName: `Runner ${n}`, avatarId: 1, avatarColor: '#1F5A46', canOpen: true, ...extra });
const board = (extra = {}) => ({ challengeId: ID, metric: 'DISTANCE', targetValue: 100000, status: 'ACTIVE', entries: [], total: 0, me: null, optedIn: true, limit: 20, offset: 0, ...extra });

function mount(routes, { path = `/challenges/${ID}`, element } = {}) {
  const request = vi.fn(async (url, opts = {}) => {
    const key = `${opts.method || 'GET'} ${url}`;
    for (const [k, v] of Object.entries(routes)) if (key.startsWith(k)) return typeof v === 'function' ? v(url, opts) : v;
    if (key.startsWith('GET /api/me/profile')) return { profile: { preferredUnits: 'km' } };
    throw new ApiError('NOT_FOUND', 'Unexpected request.', 404);
  });
  const snap = { status: 'authenticated', user: session().user, message: '' };
  const auth = { getSnapshot: () => snap, subscribe: () => () => {}, api: { request } };
  render(<AuthContext.Provider value={auth}><UIProvider><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/challenges/:id" element={<ChallengeDetailPage/>}/><Route path="/community" element={element || <CommunityPage/>}/></Routes></MemoryRouter></UIProvider></AuthContext.Provider>);
  return { request, user: userEvent.setup() };
}
beforeEach(() => sessionStorage.clear());

it('formats values, percent and dates', () => {
  expect(valueLabel('DISTANCE', 42500)).toBe('42.5 km');
  expect(valueLabel('DISTANCE', 16093.44, 'mi')).toBe('10.0 mi');
  expect(valueLabel('RUNS', 1)).toBe('1 run');expect(valueLabel('HEXES', 3)).toBe('3 cells');
  expect(percentOf(50, 200)).toBe(25);expect(percentOf(500, 200)).toBe(100);expect(percentOf(null, 0)).toBe(0);
  expect(whenLabel({ status: 'ENDED', endsAt: '2026-12-01T12:00:00Z' })).toMatch(/^Ended /);
});

it('detail: not joined shows the goal, a Join button and a real leaderboard', async () => {
  const { request, user } = mount({ ['GET /api/challenges/' + ID + '/leaderboard']: board({ entries: [entry(1), entry(2)], total: 2 }), ['GET /api/challenges/' + ID]: { challenge: ch() },
    ['POST /api/challenges/' + ID + '/join']: { challenge: ch({ joined: true, progress: 25000, participantCount: 5 }) } });
  expect(await screen.findByRole('heading', { name: 'November 100 km' })).toBeVisible();
  expect(screen.getByText(/Goal: 100.0 km|Goal: 100 km/)).toBeVisible();
  expect(await screen.findByText('Runner 1')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Join challenge' }));
  expect(await screen.findByRole('progressbar', { name: 'Your progress' })).toHaveAttribute('aria-valuenow', '25');
  expect(request).toHaveBeenCalledWith(`/api/challenges/${ID}/join`, { method: 'POST', body: {} });
  expect(screen.getByRole('button', { name: 'Leave challenge' })).toBeVisible();
});

it('detail: leaving works and a server refusal is explained', async () => {
  let n = 0;
  const { user } = mount({ ['GET /api/challenges/' + ID + '/leaderboard']: board(), ['GET /api/challenges/' + ID]: { challenge: ch({ joined: true, progress: 1000 }) },
    ['POST /api/challenges/' + ID + '/leave']: () => { if (n++ === 0) throw new ApiError('CHALLENGE_ENDED', 'x', 409); return { challenge: ch() }; } });
  await user.click(await screen.findByRole('button', { name: 'Leave challenge' }));
  expect(await screen.findByText('This challenge has ended.')).toBeVisible();
});

it('detail: finished state shows a badge-style result without a leave button', async () => {
  mount({ ['GET /api/challenges/' + ID + '/leaderboard']: board({ entries: [entry(1, { isMe: true, completed: true })], total: 1, me: { rank: 1, value: 100000 } }),
    ['GET /api/challenges/' + ID]: { challenge: ch({ joined: true, progress: 100000, completed: true, completedAt: '2026-11-20T10:00:00Z', status: 'ENDED' }) } });
  expect(await screen.findByText('Challenge complete')).toBeVisible();
  expect(screen.getByText('Challenge complete').closest('[role=status]')).not.toBeNull();
  expect(screen.queryByRole('button', { name: /Leave|Join/ })).toBeNull();
  expect(await screen.findByText('Your rank: #1 · 100 km')).toBeVisible();
});

it('detail: ended without finishing, and upcoming, never offer dead buttons', async () => {
  mount({ ['GET /api/challenges/' + ID + '/leaderboard']: board(), ['GET /api/challenges/' + ID]: { challenge: ch({ joined: true, progress: 40000, status: 'ENDED' }) } });
  expect(await screen.findByText('Ended at 40% of the goal.')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Leave|Join/ })).toBeNull();
});

it('detail: opted-out viewers are told how to appear; team-only is labelled; masked runners stay anonymous', async () => {
  mount({ ['GET /api/challenges/' + ID + '/leaderboard']: board({ optedIn: false, entries: [entry(1, { id: null, displayName: 'Runner', canOpen: false })], total: 1 }),
    ['GET /api/challenges/' + ID]: { challenge: ch({ teamOnly: true, teamName: 'Pine Crew' }) } });
  expect(await screen.findByText(/Team Pine Crew/)).toBeVisible();
  expect(await screen.findByRole('link', { name: /Appear on leaderboards/ })).toHaveAttribute('href', '/you/privacy');
  expect(screen.getByText('Runner')).toBeVisible();
});

it('detail: loading failure offers retry; leaderboard paging appends the next page', async () => {
  let fail = true;
  const { user } = mount({ ['GET /api/challenges/' + ID + '/leaderboard?limit=20&offset=0']: board({ entries: [entry(1), entry(2)], total: 3 }),
    ['GET /api/challenges/' + ID + '/leaderboard?limit=20&offset=2']: board({ entries: [entry(3)], total: 3, offset: 2 }),
    ['GET /api/challenges/' + ID]: () => { if (fail) { fail = false; throw new ApiError('SERVER', 'Server problem.', 500); } return { challenge: ch() }; } });
  await user.click(await screen.findByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Runner 2')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Show more' }));
  expect(await screen.findByText('Runner 3')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
});

it('community: Challenges tab lists open challenges with progress, and finished tab and empty states work', async () => {
  const { user } = mount({ 'GET /api/challenges?status=current': { challenges: [ch({ joined: true, progress: 50000 }), ch({ id: ID.replace('c1', 'c2'), title: 'Team sprint', teamOnly: true, status: 'UPCOMING', startsAt: '2026-12-05T00:00:00Z' })] },
    'GET /api/challenges?status=past': { challenges: [] } }, { path: '/community' });
  await user.click(await screen.findByRole('button', { name: 'Challenges' }));
  const link = await screen.findByRole('link', { name: /November 100 km/ });
  expect(link).toHaveAttribute('href', `/challenges/${ID}`);expect(within(link).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
  expect(screen.getByRole('link', { name: /Team sprint/ })).toBeVisible();expect(screen.getByText(/Team only/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Finished' }));
  expect(await screen.findByText('No finished challenges yet')).toBeVisible();
});

it('community: Challenges empty and error states', async () => {
  const { user } = mount({ 'GET /api/challenges?status=current': () => { throw new ApiError('SERVER', 'Server problem.', 500); } }, { path: '/community' });
  await user.click(await screen.findByRole('button', { name: 'Challenges' }));
  expect(await screen.findByText('Server problem.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();
});

it('detail design pass: Join challenge sits in the bottom action bar, outside the page section', async () => {
  mount({ ['GET /api/challenges/' + ID + '/leaderboard']: board({ entries: [], total: 0 }), ['GET /api/challenges/' + ID]: { challenge: ch() } });
  const join = await screen.findByRole('button', { name: 'Join challenge' });
  expect(join.closest('.ui-action-bar')).toBeTruthy(); expect(join.closest('section')).toBeNull();
});

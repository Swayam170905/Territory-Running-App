import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { AuthContext } from '../auth/context.jsx';
import { ApiError } from '../auth/errors.js';
import { session } from '../auth/test-helpers.js';
import { UIProvider } from '../ui/index.jsx';
import { HomeGoals } from './GoalRing.jsx';
import { GoalsPage } from './pages.jsx';
import { celebrationKey, featuredGoal, goalPercent, markCelebrated, parseTarget, periodKey, suggestedGoal } from './format.js';

const goal = (extra = {}) => ({ id: '00000000-0000-4000-8000-0000000000a1', metric: 'DISTANCE', period: 'WEEK', targetValue: 20000, progress: 5000, completed: false, archivedAt: null, createdAt: '2026-11-23T00:00:00Z', ...extra });

function mount(routes, ui = <GoalsPage/>) {
  const request = vi.fn(async (url, opts = {}) => {
    const key = `${opts.method || 'GET'} ${url}`;
    for (const [k, v] of Object.entries(routes)) if (key.startsWith(k)) { const out = typeof v === 'function' ? await v(url, opts) : v; return out; }
    if (key.startsWith('GET /api/me/profile')) return { profile: { preferredUnits: 'km' } };
    throw new ApiError('NOT_FOUND', 'Unexpected request.', 404);
  });
  const snap = { status: 'authenticated', user: session().user, message: '' };
  const auth = { getSnapshot: () => snap, subscribe: () => () => {}, api: { request } };
  render(<AuthContext.Provider value={auth}><UIProvider><MemoryRouter initialEntries={['/x']}><Routes><Route path="/x" element={ui}/><Route path="/goals" element={<p>Goals route</p>}/></Routes></MemoryRouter></UIProvider></AuthContext.Provider>);
  return { request, user: userEvent.setup() };
}
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

it('formats targets, percent, the suggestion and the featured goal', () => {
  expect(parseTarget('DISTANCE', '7.5')).toEqual({ value: 7500 });
  expect(parseTarget('DISTANCE', '10', 'mi')).toEqual({ value: 16093 });
  expect(parseTarget('DISTANCE', '').error).toBeTruthy();expect(parseTarget('DISTANCE', '0').error).toBeTruthy();expect(parseTarget('DISTANCE', '5000').error).toMatch(/under/);
  expect(parseTarget('RUNS', '3')).toEqual({ value: 3 });expect(parseTarget('RUNS', '2.5').error).toBeTruthy();expect(parseTarget('HEXES', '0').error).toBeTruthy();
  expect(suggestedGoal('km')).toEqual({ metric: 'DISTANCE', period: 'WEEK', targetValue: 10000 });expect(suggestedGoal('mi').targetValue).toBe(9656);
  expect(goalPercent(goal({ progress: 25000 }))).toBe(100);expect(goalPercent(goal({ targetValue: 0 }))).toBe(0);
  const a = goal({ id: 'a', progress: 1000 }), b = goal({ id: 'b', metric: 'RUNS', progress: 15000 }), c = goal({ id: 'c', period: 'YEAR', progress: 30000, completed: true });
  expect(featuredGoal([a, b, c]).id).toBe('b');expect(featuredGoal([c]).id).toBe('c');expect(featuredGoal([])).toBeNull();
  expect(periodKey('WEEK', new Date(2026, 10, 29))).toBe('2026-11-23');expect(periodKey('MONTH', new Date(2026, 10, 29))).toBe('2026-11');expect(periodKey('YEAR', new Date(2026, 10, 29))).toBe('2026');
});

it('home: shows the featured goal ring as a link with an accessible summary, and no primary button', async () => {
  mount({ 'GET /api/me/goals': { goals: [goal(), goal({ id: 'b', metric: 'RUNS', targetValue: 3, progress: 0 })], nextCursor: null } }, <HomeGoals/>);
  const link = await screen.findByRole('link', { name: /Weekly distance\. 5\.0 km of 20\.0 km\. 25 percent done\. 1 more goal\. Open goals\./ });
  expect(link).toHaveAttribute('href', '/goals');
  expect(within(link).getByRole('progressbar', { name: 'Weekly distance progress' })).toHaveAttribute('aria-valuenow', '25');
  expect(document.querySelector('.ui-button--primary')).toBeNull();
});

it('home: empty invites a goal, errors can retry, loading is announced', async () => {
  let fail = true;
  mount({ 'GET /api/me/goals': () => { if (fail) { fail = false; throw new ApiError('X', 'Offline', 0); } return { goals: [], nextCursor: null }; } }, <HomeGoals/>);
  expect(screen.getByRole('status')).toHaveTextContent('Loading goals');
  await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('link', { name: /Set a running goal/ })).toHaveAttribute('href', '/goals');
});

it('goals: first-time empty state suggests one goal and saves it optimistically', async () => {
  let release;
  const { request, user } = mount({ 'GET /api/me/goals': { goals: [], nextCursor: null },
    'POST /api/me/goals': () => new Promise(res => { release = () => res({ goal: goal({ targetValue: 10000, progress: 0 }) }); }) });
  expect(await screen.findByRole('heading', { name: 'Set your first goal' })).toBeVisible();
  expect(document.querySelectorAll('.ui-button--primary')).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: 'Set 10 km a week' }));
  expect(request).toHaveBeenCalledWith('/api/me/goals', { method: 'POST', body: { metric: 'DISTANCE', period: 'WEEK', targetValue: 10000 } });
  const list = await screen.findByRole('list', { name: 'Active goals' });
  expect(list.querySelector('li')).toHaveAttribute('aria-busy', 'true');
  expect(screen.getByRole('button', { name: 'Archive weekly distance goal' })).toBeDisabled();
  await act(async () => release());
  await waitFor(() => expect(list.querySelector('li')).not.toHaveAttribute('aria-busy'));
  expect(within(list).getByText(/0\.0 km of 10\.0 km/)).toBeVisible();
});

it('goals: a failed save is rolled back and can be retried with the same values', async () => {
  let n = 0;
  const { user } = mount({ 'GET /api/me/goals': { goals: [goal()], nextCursor: null },
    'POST /api/me/goals': () => { if (n++ === 0) throw new ApiError('INTERNAL', 'Server trouble.', 500); return { goal: goal({ id: 'n', metric: 'RUNS', targetValue: 3, progress: 0 }) }; } });
  await user.click(await screen.findByRole('button', { name: /New goal/ }));
  const dialog = screen.getByRole('dialog', { name: 'New goal' });
  await user.click(within(dialog).getByRole('button', { name: 'Runs' }));
  await user.type(within(dialog).getByLabelText('Number of runs'), '3');
  await user.click(within(dialog).getByRole('button', { name: 'Save goal' }));
  expect(await screen.findByText(/Your goal was not saved\. Server trouble\./)).toBeVisible();
  expect(screen.queryByText('Weekly runs')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByLabelText('Number of runs')).toHaveValue('3');
  await user.click(screen.getByRole('button', { name: 'Save goal' }));
  expect(await screen.findByText('Weekly runs')).toBeVisible();
});

it('goals: form validates input and refuses a duplicate metric and period before calling the server', async () => {
  const { request, user } = mount({ 'GET /api/me/goals': { goals: [goal()], nextCursor: null } });
  await user.click(await screen.findByRole('button', { name: /New goal/ }));
  await user.click(screen.getByRole('button', { name: 'Save goal' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a target.');
  await user.type(screen.getByLabelText('Distance goal (km)'), '12');
  await user.click(screen.getByRole('button', { name: 'Save goal' }));
  expect(screen.getByRole('alert')).toHaveTextContent(/already have a weekly distance goal/);
  expect(request.mock.calls.filter(([, o]) => o?.method === 'POST')).toHaveLength(0);
  await user.click(screen.getByRole('button', { name: 'Month' }));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('goals: archive asks first, removes at once, and restores the goal if it fails', async () => {
  let n = 0;
  const { user } = mount({ 'GET /api/me/goals': { goals: [goal()], nextCursor: null },
    'POST /api/me/goals/00000000-0000-4000-8000-0000000000a1/archive': () => { if (n++ === 0) throw new ApiError('INTERNAL', 'x', 500); return { goal: { id: 'a1', archived: true } }; } });
  await user.click(await screen.findByRole('button', { name: 'Archive weekly distance goal' }));
  await user.click(screen.getByRole('button', { name: 'Keep goal' }));
  expect(screen.getByText('Weekly distance')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Archive weekly distance goal' }));
  await user.click(screen.getByRole('button', { name: 'Archive goal' }));
  expect(await screen.findByText(/Could not archive that goal/)).toBeVisible();
  expect(screen.getByText('Weekly distance')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Archive weekly distance goal' }));
  await user.click(screen.getByRole('button', { name: 'Archive goal' }));
  expect(await screen.findByRole('heading', { name: 'Set your first goal' })).toBeVisible();
});

it('goals: offline disables changes and explains why; load errors can retry', async () => {
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  mount({ 'GET /api/me/goals': { goals: [goal()], nextCursor: null } });
  expect(await screen.findByText(/You are offline/)).toBeVisible();
  expect(await screen.findByRole('button', { name: /New goal/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Archive weekly distance goal' })).toBeDisabled();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
});

it('goals: a load error shows retry', async () => {
  let fail = true;
  const { user } = mount({ 'GET /api/me/goals': () => { if (fail) { fail = false; throw new ApiError('X', 'Offline', 0); } return { goals: [goal()], nextCursor: null }; } });
  await user.click(await screen.findByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Weekly distance')).toBeVisible();
});

it('goals: a reached goal is celebrated once, then remembered', async () => {
  const done = goal({ progress: 21000, completed: true });
  const { user } = mount({ 'GET /api/me/goals': { goals: [done], nextCursor: null } });
  const title = await screen.findByText('Goal reached');
  expect(title.closest('[role=status]')).not.toBeNull();
  expect(within(screen.getByRole('list', { name: 'Active goals' })).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  await user.click(screen.getByRole('button', { name: 'Nice' }));
  expect(screen.queryByText('Well run.', { exact: false })).toBeNull();
  expect(localStorage.getItem('goal-celebrated')).toContain(celebrationKey(done));
});

it('goals: an already-celebrated goal stays quiet', async () => {
  const done = goal({ progress: 21000, completed: true });
  markCelebrated(celebrationKey(done));
  mount({ 'GET /api/me/goals': { goals: [done], nextCursor: null } });
  expect(await screen.findByText('Reached')).toBeVisible();
  expect(screen.queryByText('Well run.', { exact: false })).toBeNull();
});

it('goals design pass: the featured goal is the hero figure and New goal sits in the bottom action bar', async () => {
  const { user } = mount({ 'GET /api/me/goals': { goals: [goal()], nextCursor: null } });
  const hero = (await screen.findByRole('heading', { level: 1, name: 'Goals' })).closest('.ui-hero');
  await waitFor(() => expect(hero.querySelector('.ui-hero-value .sr-only')).toHaveTextContent('25')); expect(hero).toHaveTextContent('%'); expect(hero).toHaveTextContent('Weekly distance');
  const bar = document.querySelector('.ui-action-bar');
  await user.click(within(bar).getByRole('button', { name: 'New goal' }));
  expect(screen.getByRole('dialog', { name: 'New goal' })).toBeVisible();
});
it('goals design pass: the empty state puts both first-goal choices in the action bar, offline explains why', async () => {
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  mount({ 'GET /api/me/goals': { goals: [], nextCursor: null } });
  const bar = await waitFor(() => { const node = document.querySelector('.ui-action-bar'); if (!node) throw Error('no bar'); return node; });
  expect(within(bar).getByRole('button', { name: 'Set 10 km a week' })).toBeDisabled();
  expect(within(bar).getByRole('status')).toHaveTextContent('Connect to change your goals.');
  delete navigator.onLine;
});

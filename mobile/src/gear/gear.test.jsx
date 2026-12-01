import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { AuthContext } from '../auth/context.jsx';
import { ApiError } from '../auth/errors.js';
import { session } from '../auth/test-helpers.js';
import { UIProvider } from '../ui/index.jsx';
import { EditRunSheet } from '../social/edit-run.jsx';
import { GearPage } from './pages.jsx';
import { parseDistance, percent, toInput, wear, wearText } from './format.js';

const shoe = (extra = {}) => ({ id: '00000000-0000-4000-8000-0000000000b1', name: 'Pegasus 41', brand: 'Nike', kind: 'SHOES', startDistanceM: 0, retireAtM: 800000, retiredAt: null, createdAt: '2026-11-20T00:00:00Z', distanceM: 200000, runCount: 10, isDefault: true, progress: 0.25, limitReached: false, ...extra });

function mount(routes, ui = <GearPage/>) {
  const request = vi.fn(async (url, opts = {}) => {
    const key = `${opts.method || 'GET'} ${url}`;
    for (const [k, v] of Object.entries(routes)) if (key.startsWith(k)) return typeof v === 'function' ? v(url, opts) : v;
    if (key.startsWith('GET /api/me/profile')) return { profile: { preferredUnits: 'km' } };
    throw new ApiError('NOT_FOUND', 'Unexpected request.', 404);
  });
  const snap = { status: 'authenticated', user: session().user, message: '' };
  const auth = { getSnapshot: () => snap, subscribe: () => () => {}, api: { request } };
  render(<AuthContext.Provider value={auth}><UIProvider><MemoryRouter initialEntries={['/x']}><Routes><Route path="/x" element={ui}/><Route path="/you/gear" element={<p>Gear route</p>}/></Routes></MemoryRouter></UIProvider></AuthContext.Provider>);
  return { request, user: userEvent.setup() };
}

it('formats distances, wear state and text', () => {
  expect(parseDistance('500', 'km')).toEqual({ value: 500000 });expect(parseDistance('', 'km')).toEqual({ value: null });expect(parseDistance('', 'km', { required: true }).error).toBeTruthy();
  expect(parseDistance('1', 'mi')).toEqual({ value: 1609 });expect(parseDistance('abc', 'km').error).toBeTruthy();expect(parseDistance('0', 'km', { min: 1 }).error).toBeTruthy();expect(parseDistance('999999', 'km').error).toBeTruthy();
  expect(toInput(500000, 'km')).toBe('500');expect(toInput(0, 'km')).toBe('');
  expect([wear(shoe()), wear(shoe({ distanceM: 640000 })), wear(shoe({ distanceM: 800000 })), wear(shoe({ retireAtM: null }))]).toEqual(['ok', 'soon', 'over', 'none']);
  expect(percent(shoe({ distanceM: 9e6 }))).toBe(100);
  expect(wearText(shoe(), 'km')).toBe('200 km of 800 km. 600 km left.');
});

it('empty state says why gear helps and the add flow creates shoes', async () => {
  let list = [];
  const { request, user } = mount({ 'GET /api/me/gear': () => ({ gear: list }), 'POST /api/me/gear': (_u, o) => { list = [shoe({ name: o.body.name })]; return { gear: list[0] }; } });
  expect(await screen.findByText(/wear out after a few hundred kilometres/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Add your first shoes' }));
  await user.click(screen.getByRole('button', { name: 'Add shoes' }));
  expect(await screen.findByText('Give these shoes a name.')).toBeVisible();
  await user.type(screen.getByLabelText('Name'), 'Speedgoat');await user.type(screen.getByLabelText(/Retire after/), '700');
  await user.click(screen.getByRole('button', { name: 'Add shoes' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith('/api/me/gear', { method: 'POST', body: { name: 'Speedgoat', brand: null, startDistanceM: 0, retireAtM: 700000 } }));
  expect(await screen.findByRole('list', { name: 'Shoes in use' })).toBeVisible();
});

it('shows a mileage bar and a retire warning near and past the limit', async () => {
  mount({ 'GET /api/me/gear': { gear: [shoe({ id: 'a', name: 'Near', distanceM: 700000 }), shoe({ id: 'b', name: 'Over', distanceM: 810000, isDefault: false }), shoe({ id: 'c', name: 'Fresh', isDefault: false })] } });
  expect(await screen.findByText('Getting close to the limit.')).toBeVisible();
  expect(screen.getByText('Limit reached. Consider retiring them.')).toBeVisible();
  const bars = screen.getAllByRole('progressbar');expect(bars).toHaveLength(3);
  expect(screen.getByRole('progressbar', { name: 'Over mileage' })).toHaveAttribute('aria-valuenow', '100');
});

it('retire and delete go through the options sheet; delete asks first', async () => {
  const { request, user } = mount({ 'GET /api/me/gear': { gear: [shoe()] }, 'POST /api/me/gear/': (_u) => ({ gear: shoe({ retiredAt: '2026-11-29T00:00:00Z' }) }), 'DELETE /api/me/gear/': {} });
  await user.click(await screen.findByRole('button', { name: /Pegasus 41\./ }));
  await user.click(screen.getByRole('button', { name: /Retire these shoes/ }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringMatching(/\/retire$/), { method: 'POST', body: {} }));
  expect(await screen.findByRole('list', { name: 'Retired shoes' })).toBeVisible();
  await user.click(screen.getByRole('button', { name: /Pegasus 41, retired/ }));
  await user.click(screen.getByRole('button', { name: /^Delete/ }));
  expect(await screen.findByText(/Your runs stay in your history/)).toBeVisible();
  expect(request).not.toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ method: 'DELETE' }));
  await user.click(screen.getByRole('button', { name: 'Delete shoes' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.stringMatching(/\/api\/me\/gear\/.+/), { method: 'DELETE' }));
});

it('shows an error state with retry when gear cannot load', async () => {
  let fail = true;
  const { user } = mount({ 'GET /api/me/gear': () => { if (fail) throw new ApiError('SERVER', 'Boom.', 500); return { gear: [] }; } });
  const retry = await screen.findByRole('button', { name: 'Retry' });fail = false;await user.click(retry);
  expect(await screen.findByText(/Track your shoe mileage/)).toBeVisible();
});

it('edit run: shoe picker sends gearId, offers add-shoes link when empty', async () => {
  const run = { id: 'r1', title: null, description: null, perceivedEffort: null, hiddenFromFeed: false, gearId: null };
  const onSaved = vi.fn();
  const { request, user } = mount({ 'GET /api/me/gear?retired=false': { gear: [shoe()] }, 'PATCH /api/runs/r1': (_u, o) => ({ run: { ...run, ...o.body } }) }, <EditRunSheet run={run} onClose={() => {}} onSaved={onSaved}/>);
  await user.click(await screen.findByRole('button', { name: 'Shoes: Pegasus 41' }));
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith('/api/runs/r1', { method: 'PATCH', body: { gearId: shoe().id } }));
});

it('edit run: no gear shows a link instead of a dead picker', async () => {
  const run = { id: 'r1', title: null, description: null, perceivedEffort: null, hiddenFromFeed: false, gearId: null };
  mount({ 'GET /api/me/gear?retired=false': { gear: [] } }, <EditRunSheet run={run} onClose={() => {}}/>);
  const link = await screen.findByRole('link', { name: 'Add your shoes' });
  expect(link).toHaveAttribute('href', '/you/gear');
  expect(within(link.parentElement).getByText(/Track shoe mileage/)).toBeVisible();
});

it('gear design pass: the pair in use is the hero figure, the item sheet leads with its distance, Add shoes is at the bottom', async () => {
  const { user } = mount({ 'GET /api/me/gear': { gear: [shoe({ id: 'a', name: 'Near', distanceM: 700000 })] } });
  const hero = (await screen.findByText('on Near')).closest('.ui-hero');
  expect(hero).toHaveTextContent('700 km'); expect(hero).toHaveTextContent('on Near');
  expect(document.querySelector('.ui-action-bar')).toContainElement(screen.getByRole('button', { name: 'Add shoes' }));
  await user.click(screen.getByRole('button', { name: /^Near\./ }));
  const sheet = screen.getByRole('dialog', { name: 'Near' });
  expect(sheet.querySelector('.gear-item-hero .ui-hero-figure')).toHaveTextContent('700 km');
  expect(within(sheet).getByRole('progressbar', { name: 'Near mileage' })).toBeTruthy();
});

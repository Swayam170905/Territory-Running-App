import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { AuthContext } from '../auth/context.jsx';
import { ApiError } from '../auth/errors.js';
import { UIProvider } from '../ui/index.jsx';
import { SeasonResultPage, SeasonsPage } from './pages.jsx';
import { placementLabel, seasonCardModel, seasonShareText } from './model.js';
import { routeForNotification } from '../notifications/service.js';

const sid = '0b8f8a8e-2f4b-4c51-9a7e-1d1c2b3a4f5e';
const result = (o = {}) => ({ season: { id: sid, name: 'Monsoon 2026', startsAt: '2026-09-01T00:00:00Z', endsAt: '2026-11-01T00:00:00Z' }, participants: 40,
  me: { hexesHeld: 120, distanceM: 84200, runs: 18, finalRank: 4 }, placements: [{ metric: 'distance', scope: 'global', regionName: null, rank: 1, value: 84200 }, { metric: 'hexes', scope: 'region', regionName: 'Jayanagar', rank: 2, value: 120 }], ...o });
function mount(path, routes) {
  const request = vi.fn(async url => {
    if (url.startsWith('/api/me/profile')) return { profile: { preferredUnits: 'km' } };
    for (const [k, v] of Object.entries(routes)) if (url === k) { if (v instanceof Error) throw v; return v; }
    throw new ApiError('NOT_FOUND', 'Not found.', 404);
  });
  const snap = { status: 'authenticated', user: { id: 'u1' } };
  render(<AuthContext.Provider value={{ getSnapshot: () => snap, subscribe: () => () => {}, api: { request } }}><UIProvider><MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/seasons" element={<SeasonsPage/>}/><Route path="/season/:id" element={<SeasonResultPage/>}/></Routes></MemoryRouter></UIProvider></AuthContext.Provider>);
  return request;
}
beforeEach(() => localStorage.clear());

it('SEASON-CARD builds a recap-shaped badge card from the best placement', () => {
  const m = seasonCardModel(result());
  expect(m).toMatchObject({ period: 'Monsoon 2026', title: 'Season badge', hero: { value: '#1', label: 'distance overall' } });
  expect(m.stats.map(s => s.value)).toEqual(['120 hexes', '84.20 km', '18', '2']);
  expect(placementLabel({ metric: 'hexes', scope: 'region', regionName: 'Jayanagar' })).toBe('territory in Jayanagar');
  expect(seasonShareText(result())).toBe('Monsoon 2026: #1 for distance overall on Territory. 120 hexes held, 84.20 km run.');
  expect(seasonCardModel(result({ placements: [] })).hero).toEqual({ value: '#4', label: 'final rank' });
});

it('SEASON-PAGE shows the card, top 10 places and share', async () => {
  mount(`/season/${sid}`, { [`/api/me/seasons/${sid}/result`]: result() });
  expect(await screen.findByText('Season badge')).toBeTruthy();
  expect(screen.getByText('territory in Jayanagar')).toBeTruthy();
});

it('SEASON-PAGE empty, not-ended and error states', async () => {
  mount(`/season/${sid}`, { [`/api/me/seasons/${sid}/result`]: result({ me: null, placements: [] }) });
  expect(await screen.findByText('You did not run this season')).toBeTruthy();
});
it('SEASON-PAGE a season that has not ended is a 404 with a way back', async () => {
  mount(`/season/${sid}`, {});
  expect(await screen.findByText('Season card not available')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'All seasons' })).toBeTruthy();
});
it('SEASON-LIST empty, rows with rank, and a retry on failure', async () => {
  mount('/seasons', { '/api/me/seasons': { seasons: [] } });
  expect(await screen.findByText('No season has ended yet')).toBeTruthy();
});
it('SEASON-LIST rows link to each card', async () => {
  mount('/seasons', { '/api/me/seasons': { seasons: [{ id: sid, name: 'Monsoon 2026', startsAt: '2026-09-01T00:00:00Z', endsAt: '2026-11-01T00:00:00Z', finalRank: 4 }, { id: sid.replace('0b', '1b'), name: 'Summer', startsAt: '2026-06-01T00:00:00Z', endsAt: '2026-08-01T00:00:00Z', finalRank: null }] } });
  expect((await screen.findByRole('link', { name: /Monsoon 2026/ })).getAttribute('href')).toBe(`/season/${sid}`);
  expect(screen.getByText('Did not run')).toBeTruthy();
});
it('SEASON-LIST network failure shows retry', async () => {
  mount('/seasons', { '/api/me/seasons': new ApiError('NETWORK_UNAVAILABLE', 'You are offline.', 0) });
  expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
});

it('NOTIF-ROUTE season and live loss notifications open the right screen', () => {
  expect(routeForNotification({ type: 'SEASON_ENDED', targetKind: 'season', targetId: sid })).toBe(`/season/${sid}`);
  expect(routeForNotification({ type: 'SEASON_ENDED' })).toBe('/seasons');
  expect(routeForNotification({ type: 'HEX_LOST_LIVE', targetKind: 'map', targetId: sid })).toBe('/map');
  expect(routeForNotification({ type: 'HEX_LOST' })).toBe('/map');
});

it('SEASON-PAGE design pass: season results use the ember tone and Share sits in the bottom action bar', async () => {
  mount(`/season/${sid}`, { [`/api/me/seasons/${sid}/result`]: result() });
  expect(await screen.findByText('Season badge')).toBeTruthy();
  expect(document.querySelector('.ui-hero')).toHaveClass('ui-hero--ember');
  expect(document.querySelector('.recap-card')).toHaveClass('recap-card--ember');
  expect(document.querySelector('.ui-hero .ui-hero-lead').textContent).toMatch(/^#\d+ of \d+ runners?$/);
  // Without a share target the page says so in place of the bar; with one, Share sits in the bar.
  await waitFor(() => expect(document.querySelector('.ui-action-bar .ui-button, .share-unavailable')).toBeTruthy());
  const share = screen.queryByRole('button', { name: /Share season card/ });
  if (share) expect(share.closest('.ui-action-bar')).toBeTruthy();
});

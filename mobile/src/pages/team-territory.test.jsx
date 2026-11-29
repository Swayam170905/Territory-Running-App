import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { AuthContext } from '../auth/context.jsx';
import { ApiError } from '../auth/errors.js';
import { UIProvider } from '../ui/index.jsx';
import { TeamTerritoryPage } from './team-territory-page.jsx';

const snap = { status: 'authenticated', user: { id: 'u1' } };
const mount = reply => {
  const request = vi.fn(async () => { if (reply instanceof Error) throw reply; return reply; });
  render(<AuthContext.Provider value={{ getSnapshot: () => snap, subscribe: () => () => {}, api: { request } }}><UIProvider><MemoryRouter><TeamTerritoryPage/></MemoryRouter></UIProvider></AuthContext.Provider>);
  return request;
};
const season = { id: 's1', name: 'Monsoon 2026', startsAt: '2026-11-01T00:00:00Z', endsAt: '2026-12-31T00:00:00Z', status: 'ACTIVE', daysLeft: 32 };

it('TEAM-TERRITORY shows team hexes this season, members and the team board', async () => {
  const request = mount({ season, team: { id: 't1', name: 'Pine Pack', colorHex: '#3d7a5c', hexes: 57, rank: 2 },
    members: [{ id: 'u1', displayName: 'You', hexes: 40, isMe: true }, { id: 'u2', displayName: 'Asha', hexes: 17, isMe: false }],
    board: [{ rank: 1, id: 't9', name: 'Lake Runners', colorHex: '#6f86a6', hexes: 90, members: 5, isMine: false }, { rank: 2, id: 't1', name: 'Pine Pack', colorHex: '#3d7a5c', hexes: 57, members: 2, isMine: true }] });
  expect(await screen.findByText('Team rank')).toBeTruthy(); expect(screen.getByRole('heading', { level: 1, name: 'Team territory' })).toBeTruthy();
  expect(request).toHaveBeenCalledWith('/api/teams/me/territory');
  expect(screen.getAllByText('57')).toHaveLength(2); expect(screen.getAllByText('#2').length).toBeGreaterThan(0);
  expect(screen.getByText('17 hexes this season')).toBeTruthy(); expect(screen.getByText('Lake Runners')).toBeTruthy();
  expect(screen.getByText(/2 runners · your team/)).toBeTruthy();
});
it('TEAM-TERRITORY no team, no season and network error states', async () => {
  mount(new ApiError('NO_TEAM', 'Join a team first.', 404));
  expect(await screen.findByText('No team yet')).toBeTruthy();
});
it('TEAM-TERRITORY no active season', async () => {
  mount({ season: null, team: { id: 't1', name: 'Pine Pack', colorHex: '#3d7a5c', hexes: 0, rank: null }, members: [], board: [] });
  expect(await screen.findByText('No season is running')).toBeTruthy();
});
it('TEAM-TERRITORY a failed load offers retry; an empty board explains how to start', async () => {
  mount(new ApiError('SERVER_ERROR', 'Something went wrong.', 500));
  expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
});
it('TEAM-TERRITORY empty board', async () => {
  mount({ season, team: { id: 't1', name: 'Pine Pack', colorHex: '#3d7a5c', hexes: 0, rank: null }, members: [], board: [] });
  expect(await screen.findByText(/No team holds season territory yet/)).toBeTruthy(); expect(screen.getByText('—')).toBeTruthy();
});

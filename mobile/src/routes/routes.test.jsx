import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { AuthContext } from '../auth/context.jsx';
import { UIProvider } from '../ui/index.jsx';
import { MAX_ROUTES, cleanName, deleteRoute, findRoute, routeStore, saveRoute } from './store.js';
import { MAX_WAYPOINTS, addWaypoint, planSummaryText, straightDistance } from './plan.js';
import { RoutePlanPanel, SaveRouteSheet } from './RoutePlanPanel.jsx';
import { RoutesPage } from './pages.jsx';
import { runSetup } from '../runs/setup.js';

const pts = [{ lat: 12.97, lng: 77.59 }, { lat: 12.975, lng: 77.59 }];
const plan = { cells: [{ h3: '8b61892a1ab3fff', status: 'free' }, { h3: '8b61892a1ab2fff', status: 'mine' }], distanceM: 556, summary: { free: 1, mine: 1, other: 0, restricted: 0 } };
beforeEach(() => { localStorage.clear(); routeStore('u1').reset(); routeStore('u2').reset(); runSetup.reset(); });

it('ROUTE-STORE saves per account, validates names, needs a preview and caps at 20', () => {
  expect(cleanName('  Lake   loop ')).toEqual({ name: 'Lake loop' });
  expect(cleanName('').error).toBeTruthy(); expect(cleanName('x'.repeat(41)).error).toMatch(/40/); expect(cleanName('a\u0000b').error).toBeTruthy();
  expect(saveRoute('u1', { name: 'Lake', waypoints: pts, plan: null }).error).toMatch(/Preview/);
  const { route } = saveRoute('u1', { name: 'Lake', waypoints: pts, plan });
  expect(route).toMatchObject({ name: 'Lake', cells: ['8b61892a1ab3fff', '8b61892a1ab2fff'], distanceM: 556 });
  expect(findRoute('u1', route.id).name).toBe('Lake'); expect(findRoute('u2', route.id)).toBeNull();
  expect(JSON.parse(localStorage.getItem('tr.routes.u1')).routes).toHaveLength(1); expect(localStorage.getItem('tr.routes.u2')).toBeNull();
  for (let i = 1; i < MAX_ROUTES; i++) saveRoute('u1', { name: `R${i}`, waypoints: pts, plan });
  expect(saveRoute('u1', { name: 'One more', waypoints: pts, plan }).error).toMatch(/20/);
  deleteRoute('u1', route.id); expect(findRoute('u1', route.id)).toBeNull();
});

it('ROUTE-STORE drops corrupt stored routes', () => {
  localStorage.setItem('tr.routes.u2', JSON.stringify({ routes: [{ id: 'r-abcdefgh', name: 'ok', waypoints: pts, cells: ['8b61892a1ab3fff', 'bad'], distanceM: 500 }, { id: 'nope', name: 'x', waypoints: pts, cells: ['8b61892a1ab3fff'], distanceM: 5 }, { id: 'r-zzzzzzzz', name: 'one point', waypoints: [pts[0]], cells: ['8b61892a1ab3fff'], distanceM: 5 }] }));
  routeStore('u2').reset();
  expect(routeStore('u2').get().routes.map(r => [r.id, r.cells.length])).toEqual([['r-abcdefgh', 1]]);
});

it('ROUTE-PLAN measures straight legs, caps waypoints and summarises cells', () => {
  expect(straightDistance(pts)).toBeGreaterThan(550); expect(straightDistance(pts)).toBeLessThan(560); expect(straightDistance([pts[0]])).toBe(0);
  let w = []; for (let i = 0; i < 30; i++) w = addWaypoint(w, { lat: 12 + i * 1e-4, lng: 77 });
  expect(w).toHaveLength(MAX_WAYPOINTS); expect(addWaypoint([], { lat: NaN, lng: 1 })).toEqual([]);
  expect(planSummaryText(plan.summary)).toBe('1 free · 1 yours'); expect(planSummaryText({})).toBe('No hexes');
});

it('ROUTE-PANEL guides taps, previews only with two points online, then offers Save', async () => {
  const user = userEvent.setup(), on = { onUndo: vi.fn(), onClear: vi.fn(), onPreview: vi.fn(), onSave: vi.fn(), onClose: vi.fn() };
  const { rerender } = render(<RoutePlanPanel waypoints={[]} plan={null} {...on}/>);
  expect(screen.getByText('Tap the map to add your first point.')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Undo/ })).toBeDisabled(); expect(screen.getByRole('button', { name: 'Preview hexes' })).toBeDisabled();
  rerender(<RoutePlanPanel waypoints={pts} plan={null} online={false} {...on}/>);
  expect(screen.getByText(/You are offline/)).toBeTruthy(); expect(screen.getByRole('button', { name: 'Preview hexes' })).toBeDisabled();
  rerender(<RoutePlanPanel waypoints={pts} plan={null} {...on}/>);
  await user.click(screen.getByRole('button', { name: 'Preview hexes' })); expect(on.onPreview).toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: /Undo/ })); expect(on.onUndo).toHaveBeenCalled();
  rerender(<RoutePlanPanel waypoints={pts} plan={plan} error="Each leg must be 10 km or shorter." {...on}/>);
  expect(screen.getByText(/2 hexes: 1 free · 1 yours/)).toBeTruthy(); expect(screen.getByText(/10 km/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Save route' })); expect(on.onSave).toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Close route planner' })); expect(on.onClose).toHaveBeenCalled();
});

it('ROUTE-SAVE sheet validates the name before saving', async () => {
  const user = userEvent.setup(), onSave = vi.fn(() => ({ route: {} }));
  render(<UIProvider><SaveRouteSheet onSave={onSave} onClose={() => {}}/></UIProvider>);
  await user.click(screen.getAllByRole('button', { name: 'Save route' }).at(-1));
  expect(onSave).not.toHaveBeenCalled(); expect(screen.getByText('Give this route a name.')).toBeTruthy();
  await user.type(screen.getByLabelText('Route name'), 'Lake loop');
  await user.click(screen.getAllByRole('button', { name: 'Save route' }).at(-1)); expect(onSave).toHaveBeenCalledWith('Lake loop');
});

it('ROUTE-PAGE empty state, choose for next run, delete with confirmation', async () => {
  const user = userEvent.setup(), snap = { status: 'authenticated', user: { id: 'u1' } };
  const ui = () => <AuthContext.Provider value={{ getSnapshot: () => snap, subscribe: () => () => {} }}><UIProvider><MemoryRouter><RoutesPage/></MemoryRouter></UIProvider></AuthContext.Provider>;
  const { unmount } = render(ui());
  expect(screen.getByText('No routes yet')).toBeTruthy(); expect(screen.getByRole('link', { name: /Plan a route/ }).getAttribute('href')).toBe('/map?plan=1');
  unmount();
  const { route } = saveRoute('u1', { name: 'Lake loop', waypoints: pts, plan });
  render(ui());
  await user.click(screen.getByRole('button', { name: 'Use for next run' }));
  expect(screen.getByText('Next run')).toBeTruthy();
  expect(runSetup.get().routeId).toBe(route.id);
  await user.click(screen.getByRole('button', { name: 'Delete Lake loop' }));
  await user.click(screen.getByRole('button', { name: 'Delete route' }));
  expect(findRoute('u1', route.id)).toBeNull(); expect(runSetup.get().routeId).toBeNull();
  expect(screen.getByText('No routes yet')).toBeTruthy();
});

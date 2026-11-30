import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router';
import { AuthContext } from '../auth/context.jsx';
import { UIProvider } from '../ui/index.jsx';
import { RunOptions } from './options.jsx';
import { runSetup } from './setup.js';
import { saveWorkout, workoutStore } from '../workouts/store.js';
import { routeStore, saveRoute } from '../routes/store.js';

const snap = { status: 'authenticated', user: { id: 'u1' } };
const mount = () => render(<AuthContext.Provider value={{ getSnapshot: () => snap, subscribe: () => () => {} }}><UIProvider><MemoryRouter><RunOptions/></MemoryRouter></UIProvider></AuthContext.Provider>);
beforeEach(() => { localStorage.clear(); runSetup.reset(); workoutStore.reset(); routeStore('u1').reset(); });

it('RUNOPTS pace target saves two m:ss values, rejects a reversed range and clears when switched off', async () => {
  const user = userEvent.setup(); mount();
  await user.click(screen.getByRole('switch', { name: 'Pace target' }));
  expect(runSetup.get().paceTarget).toEqual({ minSecPerKm: 300, maxSecPerKm: 360 });
  const fast = screen.getByLabelText('Fastest (min/km)');
  await user.clear(fast); await user.type(fast, '6:30'); await user.tab();
  expect(screen.getByText(/fastest pace must be quicker/)).toBeTruthy(); expect(runSetup.get().paceTarget).toBeNull();
  await user.clear(fast); await user.type(fast, '5:15'); await user.tab();
  expect(runSetup.get().paceTarget).toEqual({ minSecPerKm: 315, maxSecPerKm: 360 });
  await user.click(screen.getByRole('switch', { name: 'Pace target' }));
  expect(runSetup.get().paceTarget).toBeNull(); expect(screen.queryByLabelText('Fastest (min/km)')).toBeNull();
});

it('RUNOPTS chooses a saved workout and route; with none it links to build or plan', async () => {
  const user = userEvent.setup();
  const { unmount } = mount();
  expect(screen.getByText('No saved workouts yet.')).toBeTruthy(); expect(screen.getByRole('link', { name: 'Build a workout' })).toBeTruthy();
  expect(screen.getByText('Plan one on the map.')).toBeTruthy();
  unmount();
  const { template } = saveWorkout({ name: 'Hills', repeats: 4, work: { kind: 'time', value: 60 }, recovery: null });
  const { route } = saveRoute('u1', { name: 'Lake loop', waypoints: [{ lat: 12.97, lng: 77.59 }, { lat: 12.975, lng: 77.59 }], plan: { cells: [{ h3: '8b61892a1ab3fff' }], distanceM: 556 } });
  mount();
  await user.selectOptions(screen.getByLabelText('Interval workout'), template.id);
  await user.selectOptions(screen.getByLabelText('Planned route'), route.id);
  expect(runSetup.get()).toMatchObject({ workoutId: template.id, routeId: route.id });
  expect(screen.getByText('4 × 1:00')).toBeTruthy();
  await user.selectOptions(screen.getByLabelText('Interval workout'), '');
  expect(runSetup.get().workoutId).toBeNull();
});

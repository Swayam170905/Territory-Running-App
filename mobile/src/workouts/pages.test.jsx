import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import { UIProvider } from '../ui/index.jsx';
import { IntervalBuilderPage, IntervalsPage } from './pages.jsx';
import { findWorkout, saveWorkout, workoutStore } from './store.js';
import { runSetup } from '../runs/setup.js';

const mount = path => render(<UIProvider><MemoryRouter initialEntries={[path]}><Routes>
  <Route path="/workout/intervals" element={<IntervalsPage/>}/><Route path="/workout/intervals/new" element={<IntervalBuilderPage/>}/><Route path="/workout/intervals/:id" element={<IntervalBuilderPage/>}/>
</Routes></MemoryRouter></UIProvider>);
beforeEach(() => { localStorage.clear(); workoutStore.reset(); runSetup.reset(); });

it('WORKOUT-UI empty state links to the builder', () => {
  mount('/workout/intervals');
  expect(screen.getByText('No workouts yet')).toBeTruthy();
  expect(screen.getByRole('link', { name: /Build a workout/ }).getAttribute('href')).toBe('/workout/intervals/new');
});

it('WORKOUT-UI builder shows inline errors, keeps values, previews steps and saves', async () => {
  const user = userEvent.setup(); mount('/workout/intervals/new');
  expect(document.querySelector('.interval-total').textContent).toBe('13 steps · 22:30 timed · 2.4 km measured. First: 10:00.');
  await user.click(screen.getByRole('button', { name: 'Save workout' }));
  expect(screen.getByText('Give this workout a name.')).toBeTruthy();
  await user.type(screen.getByLabelText('Name'), '6 × 400 m');
  const work = screen.getAllByLabelText(/Distance \(metres/)[0];
  await user.clear(work); await user.type(work, '20');
  await user.click(screen.getByRole('button', { name: 'Save workout' }));
  expect(screen.getByText(/Use 50 m to 20 km/)).toBeTruthy(); expect(screen.getByLabelText('Name')).toHaveValue('6 × 400 m');
  await user.clear(work); await user.type(work, '400');
  await user.click(screen.getByRole('button', { name: 'More repeats' }));
  await user.click(screen.getByRole('button', { name: 'Save workout' }));
  expect(await screen.findByText('6 × 400 m')).toBeTruthy();
  expect(workoutStore.get().templates[0]).toMatchObject({ repeats: 7, work: { kind: 'distance', value: 400 }, recovery: { kind: 'time', value: 90 } });
});

it('WORKOUT-UI choose for next run, edit and delete', async () => {
  const user = userEvent.setup();
  const { template } = saveWorkout({ name: 'Hills', repeats: 4, work: { kind: 'time', value: 60 }, recovery: { kind: 'time', value: 60 } });
  mount('/workout/intervals');
  await user.click(screen.getByRole('button', { name: 'Use for next run' }));
  expect(runSetup.get().workoutId).toBe(template.id); expect(screen.getByText('Next run')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Delete Hills' }));
  await user.click(screen.getByRole('button', { name: 'Delete workout' }));
  expect(findWorkout(template.id)).toBeNull(); expect(runSetup.get().workoutId).toBeNull();
});

it('WORKOUT-UI edit keeps the id; a missing id shows a not-found state', async () => {
  const user = userEvent.setup();
  const { template } = saveWorkout({ name: 'Hills', repeats: 4, work: { kind: 'time', value: 60 }, recovery: null });
  const { unmount } = mount(`/workout/intervals/${template.id}`);
  const name = screen.getByLabelText('Name'); await user.clear(name); await user.type(name, 'Hill reps');
  await user.click(screen.getByRole('button', { name: 'Save workout' }));
  expect(await screen.findByText('Hill reps')).toBeTruthy(); expect(workoutStore.get().templates).toHaveLength(1);
  unmount(); mount('/workout/intervals/w-missing00');
  expect(screen.getByText('This workout is gone')).toBeTruthy();
});

it('WORKOUT-UI design pass: New workout and Save workout sit in bottom action bars', async () => {
  saveWorkout({ name: 'Hills', repeats: 4, work: { kind: 'time', value: 60 }, recovery: { kind: 'time', value: 60 } });
  const view = mount('/workout/intervals');
  expect(screen.getByRole('link', { name: 'New workout' }).closest('.ui-action-bar')).toBeTruthy();
  view.unmount(); mount('/workout/intervals/new');
  const save = screen.getByRole('button', { name: 'Save workout' });
  expect(save.closest('.ui-action-bar')).toBeTruthy(); expect(save.closest('form')).toBeTruthy();
});

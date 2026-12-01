import { expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TerritoryExplodedShowcase, { STORY_STAGES, stageIndexForProgress } from './TerritoryExplodedShowcase.jsx';
import { computeStageState, sampleElevation } from './territory3d/territorySceneBuilder.js';

test('sampleElevation returns finite topographic height values with perimeter taper', () => {
  const center = sampleElevation(0, 0);
  const edge = sampleElevation(4.6, 4.6);
  expect(Number.isFinite(center)).toBe(true);
  expect(center).toBeGreaterThan(edge);
  expect(edge).toBeGreaterThanOrEqual(0);
});

test('computeStageState transitions cleanly from assembled to exploded and back to reassembled', () => {
  const assembled = computeStageState(0.05);
  expect(assembled.terrainY).toBe(0);
  expect(assembled.gridY).toBe(0);
  expect(assembled.ownershipY).toBe(0);
  expect(assembled.routeY).toBe(0);
  expect(assembled.markerY).toBe(0);
  expect(assembled.dataY).toBe(0);

  const initial = computeStageState(0.24);
  expect(initial.routeY).toBeGreaterThan(0);
  expect(initial.markerY).toBeGreaterThan(initial.routeY);

  const exploded = computeStageState(0.65);
  expect(exploded.terrainY).toBeLessThan(-1);
  expect(exploded.gridY).toBeLessThan(0);
  expect(exploded.ownershipY).toBeGreaterThan(0);
  expect(exploded.routeY).toBeGreaterThan(exploded.ownershipY);
  expect(exploded.markerY).toBeGreaterThan(exploded.routeY);
  expect(exploded.dataY).toBeGreaterThan(exploded.markerY);
  expect(exploded.explodedAmount).toBe(1);

  const reassembled = computeStageState(1.0);
  expect(reassembled.terrainY).toBeCloseTo(0, 5);
  expect(reassembled.gridY).toBeCloseTo(0, 5);
  expect(reassembled.ownershipY).toBeCloseTo(0, 5);
  expect(reassembled.routeY).toBeCloseTo(0, 5);
  expect(reassembled.markerY).toBeCloseTo(0, 5);
  expect(reassembled.dataY).toBeCloseTo(0, 5);
});

test('stageIndexForProgress maps all five scroll ranges accurately', () => {
  expect(stageIndexForProgress(0)).toBe(0);
  expect(stageIndexForProgress(0.14)).toBe(0);
  expect(stageIndexForProgress(0.15)).toBe(1);
  expect(stageIndexForProgress(0.30)).toBe(2);
  expect(stageIndexForProgress(0.55)).toBe(3);
  expect(stageIndexForProgress(0.75)).toBe(4);
  expect(stageIndexForProgress(1.0)).toBe(4);
});

test('TerritoryExplodedShowcase renders all five storytelling stages and fires CTA cleanly', async () => {
  const user = userEvent.setup();
  const onExplore = vi.fn();
  const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

  render(<TerritoryExplodedShowcase onExplore={onExplore} />);

  // Stage 1: Intro
  expect(screen.getByRole('heading', { name: 'YOUR CITY. YOUR TERRITORY.' })).toBeInTheDocument();
  expect(screen.getByText('Every run is an opportunity to claim new ground.')).toBeInTheDocument();

  // Stage 2: Territory reveal
  await user.click(screen.getByRole('button', { name: /Jump to stage 02/i }));
  expect(screen.getByRole('heading', { name: 'EVERY STEP CLAIMS GROUND.' })).toBeInTheDocument();
  expect(screen.getByText('Your GPS route determines which territories you conquer.')).toBeInTheDocument();

  // Stage 3: Engineering reveal
  await user.click(screen.getByRole('button', { name: /Jump to stage 03/i }));
  expect(screen.getByRole('heading', { name: 'POWERED BY MOVEMENT.' })).toBeInTheDocument();
  expect(screen.getByText('Real-world routes. Dynamic territory ownership. Competitive running.')).toBeInTheDocument();

  // Stage 4: Exploded view
  await user.click(screen.getByRole('button', { name: /Jump to stage 04/i }));
  expect(screen.getByRole('heading', { name: 'THE BATTLEFIELD IS YOURS.' })).toBeInTheDocument();
  expect(screen.getByText('Explore the technology behind every territory.')).toBeInTheDocument();

  // Stage 5: Final reassembly + CTA
  await user.click(screen.getByRole('button', { name: /Jump to stage 05/i }));
  expect(screen.getByRole('heading', { name: 'RUN IT. CLAIM IT. DEFEND IT.' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /EXPLORE THE PLATFORM/i }));
  expect(onExplore).toHaveBeenCalledTimes(1);
  expect(scrollToSpy).toHaveBeenCalled();
  expect(STORY_STAGES).toHaveLength(5);
});

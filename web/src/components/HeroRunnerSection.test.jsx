import { expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import HeroRunnerSection from './HeroRunnerSection.jsx';
import PlatformFeatures from './PlatformFeatures.jsx';
import FinalCtaSection from './FinalCtaSection.jsx';
import { computeHeroSequence } from './hero3d/heroRunnerSceneBuilder.js';

test('computeHeroSequence blends stance to left-to-right sprint smoothly', () => {
  const start = computeHeroSequence(0);
  expect(start.runBlend).toBe(0);
  expect(start.runnerYaw).toBeCloseTo(-0.18, 3);

  const mid = computeHeroSequence(0.5);
  expect(mid.runBlend).toBe(1);
  expect(mid.runnerYaw).toBeCloseTo(0.04, 3);
  expect(mid.runnerX).toBeGreaterThan(start.runnerX);

  const end = computeHeroSequence(1);
  expect(end.runnerX).toBeGreaterThan(mid.runnerX);
  expect(end.terrainReveal).toBe(1);
});

test('HeroRunnerSection renders headline, CTAs, and telemetry cleanly', async () => {
  const user = userEvent.setup();
  const onNavigate = vi.fn();
  render(
    <HeroRunnerSection
      theme="dark"
      control={{ state: { kind: 'empty' }, retry: vi.fn(), device: 'desktop' }}
      state={{ kind: 'empty' }}
      device="desktop"
      heroRef={{ current: null }}
      onNavigate={onNavigate}
      isAuthenticated={false}
    />
  );

  expect(screen.getByRole('heading', { name: 'Run it. Claim it. Defend it.' })).toBeInTheDocument();
  expect(screen.getByText(/Turn your everyday runs into a battle for territory/)).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: /GET STARTED/i }));
  expect(onNavigate).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Coming soon' })).toBeDisabled();
});

test('HeroRunnerSection renders a direct APK download link when release is available', () => {
  const releaseControl = {
    state: {
      kind: 'release',
      release: {
        versionName: '1.0.3',
        apkUrl: '/downloads/territory-run-1.0.3.apk',
        sha256: 'a'.repeat(64),
        publishedAt: '2026-12-01T19:49:20Z',
        changelog: null,
      },
    },
    retry: vi.fn(),
    device: 'android',
  };
  render(
    <HeroRunnerSection
      theme="dark"
      control={releaseControl}
      state={releaseControl.state}
      device="android"
      heroRef={{ current: null }}
      onNavigate={vi.fn()}
      isAuthenticated={false}
    />
  );

  const link = screen.getByRole('link', { name: /Download APK/i });
  expect(link).toHaveAttribute('href', expect.stringContaining('/downloads/territory-run-1.0.3.apk'));
  expect(link).toHaveAttribute('download');
});

test('PlatformFeatures renders all six ecosystem pillars and triggers exploration', async () => {
  const user = userEvent.setup();
  const onExplore = vi.fn();
  render(<PlatformFeatures onExplore={onExplore} />);

  for (const name of ['GPS Running', 'Territory Conquest', 'Activities', 'Communities', 'Challenges', 'Leaderboards']) {
    expect(screen.getByRole('heading', { name })).toBeInTheDocument();
  }
  await user.click(screen.getByRole('heading', { name: 'Activities' }));
  expect(onExplore).toHaveBeenCalledTimes(1);
});

test('FinalCtaSection renders closing headline and CTA button', async () => {
  const user = userEvent.setup();
  const onStart = vi.fn();
  render(<FinalCtaSection onStart={onStart} />);

  expect(screen.getByRole('heading', { name: 'YOUR CITY. YOUR TERRITORY. YOUR LEGACY.' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /START CONQUERING/i }));
  expect(onStart).toHaveBeenCalledTimes(1);
});

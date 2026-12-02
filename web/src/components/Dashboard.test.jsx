import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Dashboard from './Dashboard.jsx';
import { saveSession, clearStoredSession } from '../services/authService.js';

describe('Dashboard Component', () => {
  afterEach(() => {
    clearStoredSession();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  it('renders welcome greeting and stats correctly', () => {
    render(<Dashboard theme="dark" onToggleTheme={() => {}} onNavigateLanding={() => {}} />);
    expect(screen.getByRole('heading', { name: /Welcome back, Prashant/i })).toBeInTheDocument();
    expect(screen.getAllByText('124.8 km')).toHaveLength(2);
    expect(screen.getByText('36')).toBeInTheDocument();
    expect(screen.getByText('268')).toBeInTheDocument();
    expect(screen.getByText('#3')).toBeInTheDocument();
    expect(screen.getByText('Level 12')).toBeInTheDocument();
  });

  it('renders active challenge, recent activity and leaderboard', () => {
    render(<Dashboard theme="light" onToggleTheme={() => {}} onNavigateLanding={() => {}} />);
    expect(screen.getByText('Conquer 25 Hexes')).toBeInTheDocument();
    expect(screen.getByText('Evening Run')).toBeInTheDocument();
    expect(screen.getByText('Aarya S.')).toBeInTheDocument();
    expect(screen.getByText('Prashant C.')).toBeInTheDocument();
    expect(screen.getByText('Vajra Clan')).toBeInTheDocument();
    expect(screen.getByText('10 Runs')).toBeInTheDocument();
  });

  it('calls onNavigateLanding when clicking Log Out', async () => {
    const handleLogout = vi.fn();
    render(<Dashboard theme="dark" onToggleTheme={() => {}} onNavigateLanding={handleLogout} />);
    const logoutBtn = screen.getByRole('button', { name: /Log Out/i });
    await userEvent.click(logoutBtn);
    expect(handleLogout).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      label: 'Map & Territories',
      buttonPattern: /^Map & Territories$/i,
      headingPattern: /UNLOCK TACTICAL SECTOR MAP & HEX CONQUEST/i,
      messagePattern: /resolution-11 hex boundaries/i,
    },
    {
      label: 'Challenges',
      buttonPattern: /^Challenges$/i,
      headingPattern: /UNLOCK OPERATIONAL CHALLENGES & OBJECTIVES/i,
      messagePattern: /daily sprint missions/i,
    },
    {
      label: 'Communities',
      buttonPattern: /^Communities$/i,
      headingPattern: /UNLOCK RUNNER COMMUNITIES & CLANS/i,
      messagePattern: /regional runner squads/i,
    },
    {
      label: 'Leaderboard',
      buttonPattern: /^Leaderboard$/i,
      headingPattern: /UNLOCK REGIONAL & GLOBAL LEADERBOARDS/i,
      messagePattern: /city-wide and global rankings/i,
    },
    {
      label: 'Activity History',
      buttonPattern: /^Activity History$/i,
      headingPattern: /UNLOCK VERIFIED RUN HISTORY & GPX LOGS/i,
      messagePattern: /pace splits, captured hex counts/i,
    },
  ])(
    'locks $label with its respective message and direct APK download link when release is available',
    async ({ buttonPattern, headingPattern, messagePattern }) => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({
            versionCode: 103,
            versionName: '1.0.3',
            apkUrl: '/downloads/territory-run-1.0.3.apk',
            sha256: 'a'.repeat(64),
            publishedAt: '2026-12-01T19:49:20Z',
            changelog: null,
          }),
        })
      );
      const handleNavigateInstall = vi.fn();
      render(
        <Dashboard
          theme="dark"
          onToggleTheme={() => {}}
          onNavigateLanding={() => {}}
          onNavigateInstall={handleNavigateInstall}
        />
      );

      await userEvent.click(screen.getByRole('button', { name: buttonPattern }));
      expect(screen.getByText(headingPattern)).toBeInTheDocument();
      expect(screen.getByText(messagePattern)).toBeInTheDocument();

      const downloadLink = await screen.findByRole('link', { name: /Download App \(v1\.0\.3\)/i });
      expect(downloadLink).toHaveAttribute('href', expect.stringContaining('/downloads/territory-run-1.0.3.apk'));
      expect(downloadLink).toHaveAttribute('download');

      await userEvent.click(screen.getByRole('button', { name: /Install Guide →/i }));
      expect(handleNavigateInstall).toHaveBeenCalledTimes(1);
    }
  );

  it('navigates to Settings view and executes onLogout from settings', async () => {
    const handleLogout = vi.fn();
    render(<Dashboard theme="dark" onToggleTheme={() => {}} onLogout={handleLogout} onNavigateLanding={() => {}} />);
    const settingsNavBtn = screen.getByRole('button', { name: /^Settings$/i });
    await userEvent.click(settingsNavBtn);
    expect(screen.getByText(/RUNNER PROFILE & SYSTEM CONFIGURATION/i)).toBeInTheDocument();
    expect(screen.getByText('Tactical Identity & Callsign')).toBeInTheDocument();
    expect(screen.getByText('Ghost Stealth Mode')).toBeInTheDocument();

    // Click Save Configuration
    const saveBtn = screen.getByRole('button', { name: /Save Configuration/i });
    await userEvent.click(saveBtn);
    expect(screen.getByText(/Configuration changes saved successfully!/i)).toBeInTheDocument();

    // Secondary Log Out button inside settings
    const logoutBtns = screen.getAllByRole('button', { name: /Log Out/i });
    expect(logoutBtns.length).toBeGreaterThanOrEqual(2);
    await userEvent.click(logoutBtns[1]);
    expect(handleLogout).toHaveBeenCalled();
  });

  it('shows locked mobile-app prompt with direct APK link and retry fallback on Run & Track tab', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        versionCode: 103,
        versionName: '1.0.3',
        apkUrl: '/downloads/territory-run-1.0.3.apk',
        sha256: 'a'.repeat(64),
        publishedAt: '2026-12-01T19:49:20Z',
        changelog: null,
      }),
    });
    vi.stubGlobal('fetch', fetcher);
    const handleNavigateInstall = vi.fn();
    render(
      <Dashboard
        theme="dark"
        onToggleTheme={() => {}}
        onNavigateLanding={() => {}}
        onNavigateInstall={handleNavigateInstall}
      />,
    );
    const runNavBtn = screen.getByRole('button', { name: /^Run & Track$/i });
    await userEvent.click(runNavBtn);
    expect(screen.getByText(/UNLOCK LIVE RUNS ON THE MOBILE APP/i)).toBeInTheDocument();
    expect(screen.queryByText(/LIVE RUN & TERRITORY CONQUEST/i)).not.toBeInTheDocument();

    const retryBtn = await screen.findByRole('button', { name: /Retry APK Download/i });
    await userEvent.click(retryBtn);
    const downloadLink = await screen.findByRole('link', { name: /Download App \(v1\.0\.3\)/i });
    expect(downloadLink).toHaveAttribute('href', expect.stringContaining('/downloads/territory-run-1.0.3.apk'));
    expect(downloadLink).toHaveAttribute('download');
    vi.unstubAllGlobals();
  });

  it('locks Communities, Leaderboard, Challenges, and History until Android app login unlocks live data', async () => {
    let hasAndroidSession = false;
    saveSession({
      accessToken: 'jwt-web-only',
      refreshToken: 'rt-web-only',
      user: { id: 'u-web', email: 'runner@gmail.com', displayName: 'Web Runner' },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const target = String(url);
        if (target.includes('/api/auth/sessions')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              sessions: hasAndroidSession
                ? [
                    { id: 's1', deviceLabel: 'macOS / Chrome', isCurrent: true },
                    { id: 's2', deviceLabel: 'Android / Chrome', isCurrent: false },
                  ]
                : [{ id: 's1', deviceLabel: 'macOS / Chrome', isCurrent: true }],
            }),
          };
        }
        if (target.includes('/api/me/stats/overview')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ lifetime: { runs: 1, distanceM: 5200 }, totals: { distanceM: 5200 } }),
          };
        }
        if (target.includes('/api/territory/me')) {
          return { ok: true, status: 200, json: async () => ({ totalHexes: 12 }) };
        }
        if (target.includes('/api/community/leaderboard')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              entries: [{ rank: 1, id: 'u2', displayName: 'Aarav M.', value: 42, isMe: false }],
              me: { rank: 4, value: 12 },
              optedIn: true,
            }),
          };
        }
        if (target.includes('/api/teams/me')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              team: { id: 't1', name: 'Apex Pacers', role: 'CAPTAIN', memberCount: 5, inviteCode: 'APEX123456' },
            }),
          };
        }
        if (target.includes('/api/community/team-leaderboard')) {
          return { ok: true, status: 200, json: async () => ({ teams: [] }) };
        }
        if (target.includes('/api/community/feed')) {
          return { ok: true, status: 200, json: async () => ({ runs: [] }) };
        }
        if (target.includes('/api/challenges')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              challenges: [
                {
                  id: 'c-live-1',
                  title: 'Monsoon 10K Objective',
                  description: 'Run 10 km across any hexes.',
                  metric: 'DISTANCE',
                  targetValue: 10000,
                  progress: 5200,
                  status: 'ACTIVE',
                  participantCount: 18,
                  joined: true,
                  completed: false,
                },
              ],
            }),
          };
        }
        if (target.includes('/api/runs')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ runs: [] }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    render(
      <Dashboard
        theme="dark"
        onToggleTheme={() => {}}
        onNavigateLanding={() => {}}
        onNavigateInstall={() => {}}
        user={{ id: 'u-web', email: 'runner@gmail.com', displayName: 'Web Runner' }}
      />
    );

    expect(await screen.findByRole('region', { name: /Android App Activation/i })).toBeInTheDocument();
    expect(screen.getByText('Locked')).toBeInTheDocument();

    // Locked Map & Territories
    await userEvent.click(screen.getByRole('button', { name: /^Map & Territories$/i }));
    expect(await screen.findByText(/UNLOCK TACTICAL SECTOR MAP & HEX CONQUEST/i)).toBeInTheDocument();

    // Locked Communities
    await userEvent.click(screen.getByRole('button', { name: /^Communities$/i }));
    expect(await screen.findByText(/UNLOCK RUNNER COMMUNITIES & CLANS/i)).toBeInTheDocument();
    expect(screen.queryByText('Bengaluru Striders')).not.toBeInTheDocument();

    // Locked Leaderboard
    await userEvent.click(screen.getByRole('button', { name: /^Leaderboard$/i }));
    expect(await screen.findByText(/UNLOCK REGIONAL & GLOBAL LEADERBOARDS/i)).toBeInTheDocument();

    // Locked Challenges
    await userEvent.click(screen.getByRole('button', { name: /^Challenges$/i }));
    expect(await screen.findByText(/UNLOCK OPERATIONAL CHALLENGES & OBJECTIVES/i)).toBeInTheDocument();

    // Locked Activity History -> simulate user logging into Android app and clicking Verify App Login
    await userEvent.click(screen.getByRole('button', { name: /^Activity History$/i }));
    expect(await screen.findByText(/UNLOCK VERIFIED RUN HISTORY & GPX LOGS/i)).toBeInTheDocument();

    hasAndroidSession = true;
    await userEvent.click(screen.getByRole('button', { name: /Verify App Login/i }));

    await waitFor(() =>
      expect(screen.getByText(/Your Android app is connected!/i)).toBeInTheDocument()
    );

    await userEvent.click(screen.getByRole('button', { name: /^Map & Territories$/i }));
    expect(await screen.findByText('All Hexes (12)')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^Communities$/i }));
    expect(await screen.findByText('Apex Pacers')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^Leaderboard$/i }));
    expect(await screen.findByText('Aarav M.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^Challenges$/i }));
    expect(await screen.findByText('Monsoon 10K Objective')).toBeInTheDocument();
  });
});

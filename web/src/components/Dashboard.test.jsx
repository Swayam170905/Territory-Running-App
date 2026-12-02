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

  it('navigates to Map & Territories view', async () => {
    render(<Dashboard theme="dark" onToggleTheme={() => {}} onNavigateLanding={() => {}} />);
    const mapNavBtn = screen.getByRole('button', { name: /Map & Territories/i });
    await userEvent.click(mapNavBtn);
    expect(screen.getByText(/TACTICAL SECTOR MAP & TERRITORY CONQUEST/i)).toBeInTheDocument();
    expect(screen.getByText('All Hexes (268)')).toBeInTheDocument();
    expect(screen.getByText('14 Vulnerable')).toBeInTheDocument();
  });

  it('navigates to Challenges view and allows claiming completed ops', async () => {
    render(<Dashboard theme="dark" onToggleTheme={() => {}} onNavigateLanding={() => {}} />);
    const challengesNavBtn = screen.getByRole('button', { name: /^Challenges$/i });
    await userEvent.click(challengesNavBtn);
    expect(screen.getByText(/OPERATIONAL CHALLENGES & OBJECTIVES/i)).toBeInTheDocument();
    expect(screen.getByText('Morning Recon Sprint')).toBeInTheDocument();

    const claimBtn = screen.getByRole('button', { name: /Claim 300 XP/i });
    expect(claimBtn).toBeInTheDocument();
    await userEvent.click(claimBtn);
    expect(screen.getByText(/Claimed \+300 XP! Tactical reward unlocked/i)).toBeInTheDocument();
  });

  it('navigates to Communities view and allows joining another clan', async () => {
    render(<Dashboard theme="dark" onToggleTheme={() => {}} onNavigateLanding={() => {}} />);
    const communitiesNavBtn = screen.getByRole('button', { name: /^Communities$/i });
    await userEvent.click(communitiesNavBtn);
    expect(screen.getByText(/TACTICAL CLANS & RUNNER GUILDS/i)).toBeInTheDocument();
    expect(screen.getByText('Bengaluru Striders')).toBeInTheDocument();

    const joinBtn = screen.getAllByRole('button', { name: /Join Clan/i })[0];
    await userEvent.click(joinBtn);
    expect(screen.getByText(/Enlisted into Bengaluru Striders!/i)).toBeInTheDocument();
  });

  it('navigates to Leaderboard view and renders podium rankings', async () => {
    render(<Dashboard theme="dark" onToggleTheme={() => {}} onNavigateLanding={() => {}} />);
    const leaderboardNavBtn = screen.getByRole('button', { name: /^Leaderboard$/i });
    await userEvent.click(leaderboardNavBtn);
    expect(screen.getByText(/REGIONAL & GLOBAL LEADERBOARD/i)).toBeInTheDocument();
    expect(screen.getByText('Bengaluru Sector')).toBeInTheDocument();
    expect(screen.getByText('Global Top 100')).toBeInTheDocument();
  });

  it('navigates to Activity History view and displays verified telemetry runs', async () => {
    render(<Dashboard theme="dark" onToggleTheme={() => {}} onNavigateLanding={() => {}} />);
    const historyNavBtn = screen.getByRole('button', { name: /^Activity History$/i });
    await userEvent.click(historyNavBtn);
    expect(screen.getByText(/VERIFIED RUN TELEMETRY & LOGS/i)).toBeInTheDocument();
    expect(screen.getByText('Evening Sector Conquest')).toBeInTheDocument();
    expect(screen.getByText('Morning Campus Recon')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /GPX/i })).toHaveLength(5);
  });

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

  it('shows locked mobile-app prompt with Download App button on Run & Track tab', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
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

    const downloadBtn = await screen.findByRole('button', { name: /Download App/i });
    await userEvent.click(downloadBtn);
    expect(handleNavigateInstall).toHaveBeenCalledTimes(1);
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

    // Locked Communities
    await userEvent.click(screen.getByRole('button', { name: /^Communities$/i }));
    expect(await screen.findByText(/Unlock Runner Communities & Clans/i)).toBeInTheDocument();
    expect(screen.queryByText('Bengaluru Striders')).not.toBeInTheDocument();

    // Locked Leaderboard
    await userEvent.click(screen.getByRole('button', { name: /^Leaderboard$/i }));
    expect(await screen.findByText(/Unlock Live Sector Leaderboards/i)).toBeInTheDocument();

    // Locked Challenges
    await userEvent.click(screen.getByRole('button', { name: /^Challenges$/i }));
    expect(await screen.findByText(/Unlock Operational Challenges/i)).toBeInTheDocument();

    // Locked Activity History -> simulate user logging into Android app and clicking Verify App Login
    await userEvent.click(screen.getByRole('button', { name: /^Activity History$/i }));
    expect(await screen.findByText(/Unlock Verified Run History/i)).toBeInTheDocument();

    hasAndroidSession = true;
    await userEvent.click(screen.getByRole('button', { name: /Verify App Login/i }));

    await waitFor(() =>
      expect(screen.getByText(/Your Android app is connected!/i)).toBeInTheDocument()
    );

    await userEvent.click(screen.getByRole('button', { name: /^Communities$/i }));
    expect(await screen.findByText('Apex Pacers')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^Leaderboard$/i }));
    expect(await screen.findByText('Aarav M.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^Challenges$/i }));
    expect(await screen.findByText('Monsoon 10K Objective')).toBeInTheDocument();
  });
});

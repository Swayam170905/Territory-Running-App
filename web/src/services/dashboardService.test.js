import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isAndroidSessionLabel,
  checkAndroidAppActivation,
  fetchLeaderboardBoard,
  fetchDashboardLiveBundle,
  createRunnerTeam,
  joinTeamByCode,
  leaveRunnerTeam,
  joinChallengeById,
  leaveChallengeById,
} from './dashboardService.js';
import { saveSession, clearStoredSession } from './authService.js';

describe('dashboardService', () => {
  beforeEach(() => {
    clearStoredSession();
    vi.restoreAllMocks();
    saveSession({
      accessToken: 'access-token-1',
      refreshToken: 'refresh-token-1',
      user: { id: 'u1', email: 'runner@example.com', displayName: 'Runner One' },
    });
  });

  afterEach(() => {
    clearStoredSession();
    vi.restoreAllMocks();
  });

  it('detects native Android APK labels while excluding Android mobile Chrome browsers', () => {
    expect(isAndroidSessionLabel('Android App')).toBe(true);
    expect(isAndroidSessionLabel('Capacitor Android Shell')).toBe(true);
    expect(isAndroidSessionLabel('Territory Run App')).toBe(true);
    expect(isAndroidSessionLabel('Android / Chrome')).toBe(false);
    expect(isAndroidSessionLabel('macOS / Safari')).toBe(false);
    expect(isAndroidSessionLabel('')).toBe(false);
  });

  it('reports web_only when browsing on desktop or Android phone Chrome without APK login', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (String(url).includes('/api/auth/sessions')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            sessions: [
              { id: 's1', deviceLabel: 'macOS / Chrome', current: true },
              { id: 's2', deviceLabel: 'Android / Chrome', current: false },
            ],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ runs: [] }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    const status = await checkAndroidAppActivation();
    expect(status.activated).toBe(false);
    expect(status.reason).toBe('web_only');
    expect(status.androidSessionCount).toBe(0);
    expect(status.hasRuns).toBe(false);
  });

  it('reports activated via android_session when a non-current native Android App session is present', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (String(url).includes('/api/auth/sessions')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            sessions: [
              { id: 's1', deviceLabel: 'Android / Chrome', current: true },
              { id: 's2', deviceLabel: 'Android App', current: false },
            ],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ runs: [] }) };
    });
    vi.stubGlobal('fetch', fetchMock);

    const status = await checkAndroidAppActivation();
    expect(status.activated).toBe(true);
    expect(status.reason).toBe('android_session');
    expect(status.androidSessionCount).toBe(1);
    expect(status.latestAndroidDevice).toBe('Android App');
  });

  it('reports activated via recorded_runs even after mobile logout', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (String(url).includes('/api/auth/sessions')) {
        return { ok: true, status: 200, json: async () => ({ sessions: [] }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ runs: [{ id: 'r1', distanceM: 4200, status: 'VALID' }] }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const status = await checkAndroidAppActivation();
    expect(status.activated).toBe(true);
    expect(status.reason).toBe('recorded_runs');
    expect(status.hasRuns).toBe(true);
  });

  it('fetches filtered leaderboard and resilient live bundle', async () => {
    const fetchMock = vi.fn(async (url) => {
      const target = String(url);
      if (target.includes('/api/community/leaderboard')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ entries: [{ rank: 1, displayName: 'Aarav', value: 40, isMe: true }], total: 1 }),
        };
      }
      if (target.includes('/api/teams/me')) {
        return { ok: true, status: 200, json: async () => ({ team: { id: 't1', name: 'Apex' } }) };
      }
      if (target.includes('/api/challenges')) {
        return { ok: false, status: 500, json: async () => ({ error: { message: 'Temporary error' } }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);

    const board = await fetchLeaderboardBoard({ metric: 'hexes', period: 'week', scope: 'global' });
    expect(board.entries).toHaveLength(1);
    expect(fetchMock.mock.calls[0][0]).toContain('period=all');

    const bundle = await fetchDashboardLiveBundle();
    expect(bundle.team).toEqual({ id: 't1', name: 'Apex' });
    expect(bundle.challenges).toEqual([]);
  });

  it('executes team and challenge mutation endpoints with required auth', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ team: { id: 't2', name: 'Pacers' }, challenge: { id: 'c1', joined: true }, left: true }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await createRunnerTeam({ name: '  Pacers  ', colorHex: '#9BEC00' });
    await joinTeamByCode('abcd1234ef');
    await leaveRunnerTeam();
    await joinChallengeById('c1');
    await leaveChallengeById('c1');

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ name: 'Pacers', colorHex: '#9BEC00' });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ inviteCode: 'ABCD1234EF' });
    expect(fetchMock.mock.calls[2][0]).toContain('/api/teams/leave');
    expect(fetchMock.mock.calls[3][0]).toContain('/api/challenges/c1/join');
    expect(fetchMock.mock.calls[4][0]).toContain('/api/challenges/c1/leave');
  });
});

import { AUTH, request } from './request.js';
import { listActiveSessions } from './authService.js';

/** API paths consumed by the authenticated web dashboard and app-unlock verification. */
export const DASHBOARD_PATHS = Object.freeze({
  RUNS: '/api/runs',
  STATS_OVERVIEW: '/api/me/stats/overview?range=week',
  TERRITORY_ME: '/api/territory/me',
  LEADERBOARD: '/api/community/leaderboard',
  TEAM_LEADERBOARD: '/api/community/team-leaderboard',
  FEED: '/api/community/feed?limit=15',
  MY_TEAM: '/api/teams/me',
  TEAMS: '/api/teams',
  JOIN_TEAM: '/api/teams/join',
  LEAVE_TEAM: '/api/teams/leave',
  CHALLENGES: '/api/challenges',
});

/**
 * Checks whether a session device label came from the native Android APK app rather than a web browser.
 * Excludes standard mobile browser labels such as `"Android / Chrome"` so viewing the website on
 * an Android phone does not falsely unlock app-gated dashboard tabs.
 * @param {string} [deviceLabel=''] Session device label returned by `/api/auth/sessions`.
 * @returns {boolean} True only when the session label identifies the Territory Run Android app shell.
 */
export function isAndroidSessionLabel(deviceLabel = '') {
  return /\bandroid\s*app\b|capacitor|territory[- ]?run|webview/i.test(String(deviceLabel || ''));
}

/**
 * Verifies whether the signed-in account has downloaded and logged into the Android app.
 * Requires a non-current native Android app session family or uploaded mobile GPS runs.
 * @returns {Promise<{
 *   activated: boolean,
 *   androidSessionCount: number,
 *   hasRuns: boolean,
 *   sessions: object[],
 *   latestAndroidDevice: string|null,
 *   reason: 'android_session'|'recorded_runs'|'web_only'
 * }>} Activation verification result.
 */
export async function checkAndroidAppActivation() {
  const [sessionsRes, runsRes] = await Promise.allSettled([
    listActiveSessions(),
    request(`${DASHBOARD_PATHS.RUNS}?limit=1`, { auth: AUTH.REQUIRED }),
  ]);

  const sessionsRaw =
    sessionsRes.status === 'fulfilled'
      ? Array.isArray(sessionsRes.value)
        ? sessionsRes.value
        : sessionsRes.value?.sessions
      : [];
  const sessions = Array.isArray(sessionsRaw) ? sessionsRaw : [];
  const androidSessions = sessions.filter(
    (s) => s?.current !== true && isAndroidSessionLabel(s?.deviceLabel)
  );
  const runs =
    runsRes.status === 'fulfilled' && Array.isArray(runsRes.value?.runs)
      ? runsRes.value.runs
      : [];

  const hasAndroidSession = androidSessions.length > 0;
  const hasRuns = runs.length > 0;
  const activated = hasAndroidSession || hasRuns;

  let reason = 'web_only';
  if (hasAndroidSession) reason = 'android_session';
  else if (hasRuns) reason = 'recorded_runs';

  return {
    activated,
    androidSessionCount: androidSessions.length,
    hasRuns,
    sessions,
    latestAndroidDevice: androidSessions[0]?.deviceLabel || null,
    reason,
  };
}

/**
 * Fetches filtered global, following, or team leaderboard standings from the backend API.
 * @param {{ metric?: 'hexes'|'distance'|'runs', period?: 'week'|'month'|'season'|'all', scope?: 'global'|'following'|'team', limit?: number }} [query] Board filter query.
 * @returns {Promise<object>} Leaderboard payload with `entries`, `me`, `total`, and `optedIn`.
 */
export async function fetchLeaderboardBoard({
  metric = 'hexes',
  period = 'all',
  scope = 'global',
  limit = 20,
} = {}) {
  const params = new URLSearchParams({
    metric,
    period: metric === 'hexes' ? 'all' : period,
    scope,
    limit: String(limit),
  });
  return request(`${DASHBOARD_PATHS.LEADERBOARD}?${params.toString()}`, {
    auth: AUTH.REQUIRED,
  });
}

/**
 * Fetches live territory, stats, runs, challenges, team, and leaderboard data for an app-unlocked runner.
 * @returns {Promise<object>} Aggregated dashboard live bundle.
 */
export async function fetchDashboardLiveBundle() {
  const [
    overviewRes,
    territoryRes,
    leaderboardRes,
    teamBoardRes,
    feedRes,
    myTeamRes,
    challengesRes,
    runsRes,
  ] = await Promise.allSettled([
    request(DASHBOARD_PATHS.STATS_OVERVIEW, { auth: AUTH.REQUIRED }),
    request(DASHBOARD_PATHS.TERRITORY_ME, { auth: AUTH.REQUIRED }),
    fetchLeaderboardBoard({ metric: 'hexes', period: 'all', scope: 'global', limit: 20 }),
    request(DASHBOARD_PATHS.TEAM_LEADERBOARD, { auth: AUTH.REQUIRED }),
    request(DASHBOARD_PATHS.FEED, { auth: AUTH.REQUIRED }),
    request(DASHBOARD_PATHS.MY_TEAM, { auth: AUTH.REQUIRED }),
    request(DASHBOARD_PATHS.CHALLENGES, { auth: AUTH.REQUIRED }),
    request(`${DASHBOARD_PATHS.RUNS}?limit=20`, { auth: AUTH.REQUIRED }),
  ]);

  const valueOr = (res, fallback) => (res.status === 'fulfilled' && res.value ? res.value : fallback);

  const overview = valueOr(overviewRes, null);
  const territory = valueOr(territoryRes, null);
  const leaderboard = valueOr(leaderboardRes, { entries: [], total: 0, me: null, optedIn: false });
  const teamLeaderboard = valueOr(teamBoardRes, { teams: [] });
  const feed = valueOr(feedRes, { runs: [] });
  const myTeam = valueOr(myTeamRes, { team: null });
  const challenges = valueOr(challengesRes, { challenges: [] });
  const runs = valueOr(runsRes, { runs: [] });

  return {
    overview,
    territory,
    leaderboard,
    teamLeaderboard: Array.isArray(teamLeaderboard.teams) ? teamLeaderboard.teams : [],
    feed: Array.isArray(feed.runs) ? feed.runs : [],
    team: myTeam.team ?? null,
    challenges: Array.isArray(challenges.challenges) ? challenges.challenges : [],
    runs: Array.isArray(runs.runs) ? runs.runs : [],
  };
}

/**
 * Creates a new runner team on the server and assigns the signed-in user as captain.
 * @param {{ name: string, colorHex?: string }} payload Team name and hex color.
 * @returns {Promise<{ team: object }>} Created team envelope.
 */
export async function createRunnerTeam({ name, colorHex = '#9BEC00' }) {
  return request(DASHBOARD_PATHS.TEAMS, {
    method: 'POST',
    auth: AUTH.REQUIRED,
    body: { name: String(name || '').trim(), colorHex },
  });
}

/**
 * Joins an existing runner team using its 10-character invite code.
 * @param {string} inviteCode Team invite code.
 * @returns {Promise<{ team: object }>} Joined team envelope.
 */
export async function joinTeamByCode(inviteCode) {
  return request(DASHBOARD_PATHS.JOIN_TEAM, {
    method: 'POST',
    auth: AUTH.REQUIRED,
    body: { inviteCode: String(inviteCode || '').trim().toUpperCase() },
  });
}

/**
 * Leaves the signed-in runner's current team.
 * @returns {Promise<{ left: boolean }>} Server confirmation.
 */
export async function leaveRunnerTeam() {
  return request(DASHBOARD_PATHS.LEAVE_TEAM, {
    method: 'POST',
    auth: AUTH.REQUIRED,
    body: {},
  });
}

/**
 * Joins a public or team challenge by ID.
 * @param {string} challengeId Challenge UUID.
 * @returns {Promise<{ challenge: object }>} Updated challenge DTO.
 */
export async function joinChallengeById(challengeId) {
  return request(`${DASHBOARD_PATHS.CHALLENGES}/${encodeURIComponent(challengeId)}/join`, {
    method: 'POST',
    auth: AUTH.REQUIRED,
    body: {},
  });
}

/**
 * Leaves an active joined challenge before it ends.
 * @param {string} challengeId Challenge UUID.
 * @returns {Promise<{ challenge: object }>} Updated challenge DTO.
 */
export async function leaveChallengeById(challengeId) {
  return request(`${DASHBOARD_PATHS.CHALLENGES}/${encodeURIComponent(challengeId)}/leave`, {
    method: 'POST',
    auth: AUTH.REQUIRED,
    body: {},
  });
}

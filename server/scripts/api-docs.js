'use strict';

// Generates docs/API.md and docs/openapi.yaml from one route table and the real zod schemas.
// Usage: node scripts/api-docs.js          (write both files)
//        node scripts/api-docs.js --check  (exit 1 when the files are out of date)
// api-tests/api-docs-unit.test.js checks that this table matches the routers.
const fs = require('node:fs');
const path = require('node:path');
const { z } = require('zod');

const auth = require('../src/auth/validation');
const runs = require('../src/runs/validation');
const social = require('../src/social/validation');
const gear = require('../src/gear/validation');
const goals = require('../src/goals/validation');
const challenges = require('../src/challenges/validation');
const profile = require('../src/profile/validation');
const { deleteBody } = require('../src/profile/routes');
const { registerSchema, unregisterSchema } = require('../src/notifications/devices');
const { patchSchema: preferencePatch } = require('../src/notifications/preferences');
const territory = require('../src/territory/routes').schemas;
const community = require('../src/community/routes').schemas;
const stats = require('../src/stats/routes').schemas;
const seasons = require('../src/seasons/routes').schemas;
const notifications = require('../src/notifications/routes').schemas;

const DOCS_DIR = path.resolve(__dirname, '../../docs');
const API_VERSION = '1.0.0';
const JSON_INDENT = 2;

/** Access levels: none (public), user (Bearer or session cookie), user* (also works while deletion is pending). */
const A = { NONE: 'none', USER: 'user', DELETED_OK: 'user*', OPTIONAL: 'optional', COOKIE: 'cookie' };

/**
 * Route table. Each entry: [method, path, access, summary, input, success, response, errors].
 * input: { query, body } zod schemas. path uses OpenAPI {param} syntax.
 */
const GROUPS = [
  ['System', 'Health probes, app releases and APK downloads.', [
    ['GET', '/api/live', A.NONE, 'Liveness probe (process is up).', {}, 200, '{ status }', []],
    ['GET', '/api/ready', A.NONE, 'Readiness probe (database reachable, not shutting down).', {}, 200, '{ status }', ['503 { status: "not_ready" }']],
    ['GET', '/api/health', A.NONE, 'Legacy health check with database status.', {}, 200, '{ status, db, time }', ['503 degraded body']],
    ['GET', '/api/releases/latest', A.NONE, 'Newest active Android release.', {}, 200, '{ versionCode, versionName, apkUrl, sha256, changelog, publishedAt }', ['404 NO_RELEASE']],
    ['GET', '/downloads/{file}', A.NONE, 'Download a registered APK (attachment).', {}, 200, 'APK bytes', ['404 NOT_FOUND']],
  ]],
  ['Auth', 'Registration, sign-in, token refresh, sessions, email verification and passwords. See docs/AUTH.md.', [
    ['POST', '/api/auth/register', A.NONE, 'Create a password account and sign in.', { body: auth.registerBody }, 201, '{ accessToken, refreshToken, expiresIn, user }', ['400 INVALID_INPUT', '401 AUTH_FAILED', '429 RATE_LIMITED']],
    ['POST', '/api/auth/login', A.NONE, 'Sign in with email and password (functional endpoint).', { body: auth.loginBody }, 200, '{ accessToken, refreshToken, expiresIn, user }', ['401 AUTH_FAILED', '403 ACCOUNT_SUSPENDED', '429 RATE_LIMITED']],
    ['POST', '/api/auth/refresh', A.NONE, 'Rotate a refresh token (functional endpoint).', { body: auth.refreshBody }, 200, '{ accessToken, refreshToken, expiresIn, user }', ['401 INVALID_REFRESH_TOKEN', '401 REFRESH_REUSED', '401 REFRESH_RETRY_EXHAUSTED']],
    ['POST', '/api/auth/logout', A.NONE, 'Revoke the refresh-token family. Idempotent.', { body: auth.refreshBody }, 204, '—', []],
    ['GET', '/api/auth/google/state', A.NONE, 'Issue a signed, 10-minute Google sign-in nonce.', { query: auth.emptyBody }, 200, '{ state, expiresIn }', []],
    ['POST', '/api/auth/google', A.NONE, 'Sign in or sign up with a Google ID token.', { body: auth.googleBody }, 200, '{ accessToken, refreshToken, expiresIn, user }', ['401 INVALID_GOOGLE_TOKEN', '403 GOOGLE_EMAIL_UNVERIFIED', '409 ACCOUNT_LINK_REQUIRED', '503 GOOGLE_UNAVAILABLE']],
    ['POST', '/api/auth/google/link', A.USER, 'Link a Google identity to the signed-in account.', { body: auth.googleBody }, 200, '{ identities }', ['409 IDENTITY_CONFLICT']],
    ['GET', '/api/auth/identities', A.USER, 'Sign-in methods linked to the account.', { query: auth.emptyBody }, 200, '{ identities }', []],
    ['GET', '/api/auth/sessions', A.USER, 'Active sessions (refresh families) with coarse device labels.', { query: auth.emptyBody }, 200, '{ sessions }', []],
    ['DELETE', '/api/auth/sessions/{id}', A.USER, 'Revoke one of my sessions.', { body: auth.emptyBody }, 204, '—', ['404 NOT_FOUND']],
    ['POST', '/api/auth/session', A.NONE, 'Cookie sign-in for browsers; sets HttpOnly session + CSRF cookies. Needs a trusted Origin.', { body: auth.loginBody }, 201, '{ user, csrfToken, expiresIn }', ['401 AUTH_FAILED', '403 CSRF_REJECTED']],
    ['POST', '/api/auth/session/refresh', A.COOKIE, 'Rotate the refresh token inside the session cookie. CSRF-checked.', { body: auth.emptyBody }, 200, '{ user, csrfToken, expiresIn }', ['401 INVALID_REFRESH_TOKEN', '401 REFRESH_REUSED', '403 CSRF_REJECTED']],
    ['DELETE', '/api/auth/session', A.COOKIE, 'Cookie sign-out: revoke the family and clear cookies. Idempotent.', {}, 204, '—', ['403 CSRF_REJECTED']],
    ['POST', '/api/auth/verify-email/request', A.USER, 'Send a verification email (24 h link).', { body: auth.emptyBody }, 202, '{ message }', []],
    ['POST', '/api/auth/verify-email/confirm', A.OPTIONAL, 'Confirm an email-verification token.', { body: auth.actionBody }, 200, '{ message }', ['404 ACTION_TOKEN_NOT_FOUND', '409 ACTION_TOKEN_USED', '410 ACTION_TOKEN_EXPIRED']],
    ['POST', '/api/auth/password/forgot', A.NONE, 'Request a reset email. Always 202 (no account oracle).', { body: auth.forgotBody }, 202, '{ message }', []],
    ['POST', '/api/auth/password/reset', A.OPTIONAL, 'Set a new password with a 30-minute reset token; signs out every session.', { body: auth.resetBody }, 200, '{ message }', ['404 ACTION_TOKEN_NOT_FOUND', '409 ACTION_TOKEN_USED', '410 ACTION_TOKEN_EXPIRED']],
    ['POST', '/api/auth/password/change', A.USER, 'Change password; other sessions are signed out.', { body: auth.changeBody }, 200, '{ message }', ['401 AUTH_FAILED', '403 PASSWORD_NOT_SET']],
  ]],
  ['Profile and account', 'Own profile, privacy, consents, data export and account deletion.', [
    ['GET', '/api/me', A.USER, 'The signed-in user.', { query: profile.empty }, 200, '{ id, email, displayName, createdAt, emailVerified }', []],
    ['GET', '/api/me/profile', A.USER, 'Own profile with editing options.', { query: profile.empty }, 200, '{ profile, options }', []],
    ['PATCH', '/api/me/profile', A.USER, 'Update display name, avatar, units or bio.', { body: profile.profilePatch }, 200, '{ profile }', ['409 DISPLAY_NAME_UNAVAILABLE']],
    ['GET', '/api/me/privacy', A.USER, 'Privacy settings.', { query: profile.empty }, 200, '{ privacy }', []],
    ['PATCH', '/api/me/privacy', A.USER, 'Update visibility, leaderboards, route sharing, hidden home area.', { body: profile.privacyPatch }, 200, '{ privacy }', []],
    ['GET', '/api/users/{id}/profile', A.USER, "Another runner's public profile.", { query: profile.empty }, 200, '{ profile, viewer }', ['404 NOT_FOUND']],
    ['GET', '/api/admin/users/{id}/name-history', A.USER, 'Display-name history (ADMIN role only).', { query: profile.empty }, 200, '{ history }', ['403 FORBIDDEN']],
    ['GET', '/api/me/consents', A.USER, 'Consent state per policy, with etags.', { query: profile.empty }, 200, '{ consents, history }', []],
    ['POST', '/api/me/consents', A.USER, 'Accept or withdraw a policy version (If-Match etag required after the first record).', { body: profile.consentBody }, 200, '{ consents, history }', ['409 CONSENT_VERSION_CHANGED', '409 CONSENT_CHANGED']],
    ['POST', '/api/me/export', A.USER, 'Start an encrypted data export, or return the one in progress (kept 24 h).', { body: profile.empty }, 202, '{ export }', []],
    ['GET', '/api/me/export/{id}', A.DELETED_OK, 'Export file when ready (200 attachment); 202 { export } while pending.', { query: profile.empty }, 200, 'JSON attachment', ['404 NOT_FOUND', '409 EXPORT_FAILED']],
    ['DELETE', '/api/me', A.DELETED_OK, 'Delete the account after re-authentication (password or fresh Google token).', { body: deleteBody }, 204, '—', ['401 REAUTHENTICATION_REQUIRED']],
  ]],
  ['Runs', 'Run recording (idempotent client keys) and history. Requires a supported app version (426 otherwise).', [
    ['GET', '/api/runs', A.USER, 'My runs, newest first, with filters.', { query: runs.list }, 200, '{ runs, nextCursor, recordingAllowed }', ['400 INVALID_CURSOR']],
    ['POST', '/api/runs', A.USER, 'Start a run (201 new, 200 replay of the same clientRunId).', { body: runs.create }, 201, '{ created, run, serverTime }', ['403 EMAIL_VERIFICATION_REQUIRED', '409 RUN_ACTIVE', '409 CONSENT_REQUIRED', '426 UPDATE_REQUIRED']],
    ['GET', '/api/runs/{id}', A.USER, 'Run detail with points after a sequence number.', { query: runs.detail }, 200, '{ run, points, nextPointSeq }', ['404 NOT_FOUND']],
    ['GET', '/api/runs/{id}/claim', A.USER, 'Territory claim result of a finished run.', {}, 200, '{ runId, status, distanceM, claim }', ['404 NOT_FOUND']],
    ['POST', '/api/runs/{id}/points', A.USER, 'Upload a batch of up to 500 points (idempotent by batchKey).', { body: runs.batch }, 200, '{ highestSeq, duplicate, sequenceGaps, recordingAllowed }', ['400 DUPLICATE_SEQUENCE', '409 IDEMPOTENCY_CONFLICT', '409 RUN_FINISHED', '409 RUN_POINT_LIMIT']],
    ['POST', '/api/runs/{id}/signals', A.USER, 'Record device/GPS events (idempotent by eventId).', { body: runs.signal }, 200, '{ accepted }', ['409 RUN_FINISHED']],
    ['POST', '/api/runs/{id}/pause', A.USER, 'Pause recording.', { body: runs.control }, 200, '{ run }', ['409 RUN_STATE_CHANGED', '409 CONTROL_OUT_OF_ORDER']],
    ['POST', '/api/runs/{id}/resume', A.USER, 'Resume recording.', { body: runs.control }, 200, '{ run }', ['409 RUN_STATE_CHANGED', '409 CONTROL_OUT_OF_ORDER']],
    ['POST', '/api/runs/{id}/finish', A.USER, 'Finish, validate and claim territory.', { body: runs.finish }, 200, '{ run, newBadges? }', ['400 INVALID_END_TIME', '409 UPLOAD_INCOMPLETE', '409 RUN_STILL_MOVING']],
    ['POST', '/api/runs/{id}/end-stale', A.USER, 'End a run left open on another device after 10 minutes of silence.', { body: runs.empty }, 200, '{ run }', ['409 RUN_RECENTLY_ACTIVE']],
    ['DELETE', '/api/runs/{id}', A.USER, 'Discard a run that has not claimed territory (soft delete).', { body: runs.empty }, 204, '—', ['404 NOT_FOUND', '409 RUN_ALREADY_CLAIMED']],
    ['PATCH', '/api/runs/{id}', A.USER, 'Edit effort, feed visibility or gear of my run.', { body: social.editRun }, 200, '{ run }', ['404 NOT_FOUND']],
  ]],
  ['Territory', 'Hex map, my territory, live losses and route planning.', [
    ['GET', '/api/territory/me', A.USER, 'Cells I hold, newest first.', { query: territory.mineQuery }, 200, '{ hexes, count, nextCursor }', ['400 INVALID_CURSOR']],
    ['GET', '/api/territory/hexes', A.USER, 'Owned cells inside a bounding box.', { query: territory.boxQuery }, 200, '{ hexes, truncated, restricted }', ['400 INVALID_BOUNDS']],
    ['GET', '/api/territory/live-losses', A.USER, 'Cells lost since a time (polled while recording).', { query: territory.liveQuery }, 200, '{ lost, region }', []],
    ['POST', '/api/territory/route-plan', A.USER, 'Preview the cells a planned route would cross.', { query: territory.empty, body: territory.planBody }, 200, '{ cells, distanceM, summary }', ['400 LEG_TOO_LONG', '400 ROUTE_TOO_LONG']],
  ]],
  ['Social', 'Kudos, comments, blocks and reports. Hidden or blocked targets are 404.', [
    ['PUT', '/api/runs/{id}/kudos', A.USER, 'Give kudos (idempotent).', {}, 200, '{ kudosCount, gaveKudos }', ['404 NOT_FOUND']],
    ['DELETE', '/api/runs/{id}/kudos', A.USER, 'Remove kudos (idempotent).', {}, 200, '{ kudosCount, gaveKudos }', ['404 NOT_FOUND']],
    ['GET', '/api/runs/{id}/comments', A.USER, 'Comments on a run, oldest first.', { query: social.listQuery }, 200, '{ comments, count, nextCursor }', ['404 NOT_FOUND']],
    ['POST', '/api/runs/{id}/comments', A.USER, 'Comment on a run.', { body: social.commentBody }, 201, '{ comment }', ['409 COMMENT_LIMIT']],
    ['DELETE', '/api/runs/{id}/comments/{commentId}', A.USER, 'Delete my comment, or any comment on my run.', {}, 200, '{ deleted }', ['404 NOT_FOUND']],
    ['PUT', '/api/users/{id}/block', A.USER, 'Block a user (idempotent).', {}, 200, '{ blocked }', ['400 INVALID_TARGET', '409 BLOCK_LIMIT']],
    ['DELETE', '/api/users/{id}/block', A.USER, 'Unblock a user (idempotent).', {}, 200, '{ blocked }', []],
    ['GET', '/api/me/blocks', A.USER, 'Users I blocked.', { query: social.listQuery }, 200, '{ blocks, nextCursor }', []],
    ['POST', '/api/reports', A.USER, 'Report a run, comment or user (201 new, 200 repeat).', { body: social.reportBody }, 201, '{ reported, created }', ['404 NOT_FOUND']],
  ]],
  ['Community', 'Leaderboards, feed, search, follows and teams.', [
    ['GET', '/api/community/leaderboard', A.USER, 'Ranked leaderboard (offset paging by rank).', { query: community.boardQuery }, 200, '{ entries, total, me }', []],
    ['GET', '/api/community/season', A.USER, 'Current season summary.', { query: community.empty }, 200, '{ season, lastSeason }', []],
    ['GET', '/api/community/feed', A.USER, "Recent runs of people I follow.", { query: community.listQuery }, 200, '{ runs, nextCursor }', []],
    ['GET', '/api/community/search', A.USER, 'Search runners by display name.', { query: community.searchQuery }, 200, '{ users }', []],
    ['GET', '/api/community/team-leaderboard', A.USER, 'Top teams by cells held (top 50).', { query: community.empty }, 200, '{ teams }', []],
    ['GET', '/api/me/followers', A.USER, 'My followers.', { query: community.listQuery }, 200, '{ users, count, nextCursor }', []],
    ['GET', '/api/me/following', A.USER, 'People I follow.', { query: community.listQuery }, 200, '{ users, count, nextCursor }', []],
    ['GET', '/api/me/follow-requests', A.USER, 'Pending follow requests to me.', { query: community.listQuery }, 200, '{ requests, count, nextCursor }', []],
    ['POST', '/api/me/follow-requests/{id}/accept', A.USER, 'Accept a follow request.', { body: community.empty }, 200, '{ status }', ['404 NOT_FOUND']],
    ['POST', '/api/me/follow-requests/{id}/decline', A.USER, 'Decline a follow request.', { body: community.empty }, 200, '{ status }', ['404 NOT_FOUND']],
    ['PUT', '/api/users/{id}/follow', A.USER, 'Follow (or request to follow) a runner. Idempotent.', {}, 200, '{ following, requested, status }', ['409 FOLLOW_LIMIT']],
    ['DELETE', '/api/users/{id}/follow', A.USER, 'Unfollow or cancel a request. Idempotent.', {}, 200, '{ following, requested, status }', []],
    ['GET', '/api/teams/me', A.USER, 'My team, or null.', { query: community.empty }, 200, '{ team }', []],
    ['GET', '/api/teams/me/members', A.USER, 'Members of my team (at most 50).', { query: community.empty }, 200, '{ members }', ['404 NOT_FOUND']],
    ['GET', '/api/teams/me/territory', A.USER, "Cells held by my team's members.", { query: community.empty }, 200, '{ hexes, count }', ['404 NOT_FOUND']],
    ['GET', '/api/teams/me/activity', A.USER, "Recent runs of my team's members.", { query: community.listQuery }, 200, '{ runs, nextCursor }', ['404 NOT_FOUND']],
    ['POST', '/api/teams', A.USER, 'Create a team (I become captain).', { body: community.createBody }, 201, '{ team }', ['409 ALREADY_IN_TEAM', '409 TEAM_NAME_TAKEN']],
    ['POST', '/api/teams/join', A.USER, 'Join a team by invite code.', { body: community.joinBody }, 200, '{ team }', ['404 NOT_FOUND', '409 TEAM_FULL']],
    ['POST', '/api/teams/leave', A.USER, 'Leave my team.', { body: community.empty }, 200, '{ left }', ['404 NOT_FOUND']],
    ['DELETE', '/api/teams/me/members/{id}', A.USER, 'Captain removes a member.', {}, 200, '{ removed }', ['403 FORBIDDEN', '404 NOT_FOUND']],
  ]],
  ['Stats', 'Personal statistics, records, achievements and splits.', [
    ['GET', '/api/me/stats/overview', A.USER, 'Distance/time/cells series for a week, month or year.', { query: stats.overviewQuery }, 200, '{ range, bucket, series, totals }', []],
    ['GET', '/api/me/stats/recap', A.USER, 'Weekly or yearly recap.', { query: stats.recapQuery }, 200, '{ period, from, to, runs, distanceM, … }', []],
    ['GET', '/api/me/stats/records', A.USER, 'Personal records (longest, fastest 1k/5k/10k/half).', { query: stats.empty }, 200, '{ longestDistance, longestDuration, fastest, streak }', []],
    ['GET', '/api/me/stats/run-records/{id}', A.USER, 'Records set by one run.', {}, 200, '{ runId, firstRun, records }', ['404 NOT_FOUND']],
    ['GET', '/api/me/stats/achievements', A.USER, 'Badges with progress.', { query: stats.empty }, 200, '{ badges }', []],
    ['GET', '/api/me/run-splits/{id}', A.USER, 'Per-km or per-mile splits of a run.', { query: stats.splitsQuery }, 200, '{ unit, splits, movingDistanceM, movingDurationS }', ['404 NOT_FOUND']],
  ]],
  ['Notifications', 'In-app notifications, preferences and push devices.', [
    ['GET', '/api/me/notifications', A.USER, 'My notifications, newest first.', { query: notifications.listQuery }, 200, '{ notifications, nextCursor }', ['400 INVALID_CURSOR']],
    ['GET', '/api/me/notifications/unread-count', A.USER, 'Unread count.', { query: notifications.empty }, 200, '{ unreadCount }', []],
    ['POST', '/api/me/notifications/read-all', A.USER, 'Mark all read.', { body: notifications.empty }, 200, '{ unreadCount }', []],
    ['POST', '/api/me/notifications/{id}/read', A.USER, 'Mark one read.', { body: notifications.empty }, 200, '{ unreadCount, readAt }', ['404 NOT_FOUND']],
    ['GET', '/api/me/notification-preferences', A.USER, 'Notification preferences.', { query: notifications.empty }, 200, 'preferences object', []],
    ['PATCH', '/api/me/notification-preferences', A.USER, 'Update preferences and quiet hours.', { body: preferencePatch }, 200, 'preferences object', []],
    ['PUT', '/api/me/devices', A.USER, 'Register this phone for push (at most 5 per account).', { body: registerSchema }, 200, '{ registered }', []],
    ['POST', '/api/me/devices/unregister', A.USER, 'Remove a push token.', { body: unregisterSchema }, 200, '{ registered }', []],
  ]],
  ['Goals', 'Personal weekly, monthly or yearly goals.', [
    ['GET', '/api/me/goals', A.USER, 'Goals with progress.', { query: goals.list }, 200, '{ goals, nextCursor }', ['400 INVALID_CURSOR']],
    ['POST', '/api/me/goals', A.USER, 'Create a goal.', { body: goals.create }, 201, '{ goal }', ['409 GOAL_EXISTS']],
    ['POST', '/api/me/goals/{id}/archive', A.USER, 'Archive a goal (idempotent).', { body: goals.archive }, 200, '{ goal, archived }', ['404 NOT_FOUND']],
  ]],
  ['Gear', 'Running shoes and their mileage (at most 50 items, returned whole).', [
    ['GET', '/api/me/gear', A.USER, 'My gear with mileage.', { query: gear.list }, 200, '{ gear }', []],
    ['POST', '/api/me/gear', A.USER, 'Add gear.', { body: gear.create }, 201, '{ gear }', ['409 GEAR_LIMIT']],
    ['PATCH', '/api/me/gear/{id}', A.USER, 'Edit gear.', { body: gear.update }, 200, '{ gear }', ['404 NOT_FOUND']],
    ['POST', '/api/me/gear/{id}/retire', A.USER, 'Retire gear.', { body: gear.empty }, 200, '{ gear }', ['404 NOT_FOUND']],
    ['POST', '/api/me/gear/{id}/restore', A.USER, 'Un-retire gear.', { body: gear.empty }, 200, '{ gear }', ['404 NOT_FOUND']],
    ['DELETE', '/api/me/gear/{id}', A.USER, 'Delete gear (runs keep their history, gear link set to NULL).', {}, 204, '—', ['404 NOT_FOUND']],
  ]],
  ['Challenges', 'Public and team challenges.', [
    ['GET', '/api/challenges', A.USER, 'Current or past challenges.', { query: challenges.list }, 200, '{ challenges, nextCursor }', ['400 INVALID_CURSOR']],
    ['GET', '/api/challenges/{id}', A.USER, 'Challenge detail with my progress.', { query: challenges.empty }, 200, '{ challenge }', ['404 NOT_FOUND']],
    ['GET', '/api/challenges/{id}/leaderboard', A.USER, 'Challenge leaderboard (offset paging by rank).', { query: challenges.board }, 200, '{ entries, total, me }', ['404 NOT_FOUND']],
    ['POST', '/api/challenges/{id}/join', A.USER, 'Join a challenge (idempotent).', { body: challenges.empty }, 200, '{ challenge }', ['409 CHALLENGE_ENDED']],
    ['POST', '/api/challenges/{id}/leave', A.USER, 'Leave a challenge (idempotent).', { body: challenges.empty }, 200, '{ challenge }', ['409 CHALLENGE_ENDED']],
  ]],
  ['Seasons', 'Season archive and final results.', [
    ['GET', '/api/me/seasons', A.USER, 'Ended seasons with my final rank, newest first.', { query: seasons.archiveQuery }, 200, '{ seasons, nextCursor }', ['400 INVALID_CURSOR']],
    ['GET', '/api/me/seasons/{id}/result', A.USER, 'Final standings and my placement in one season.', { query: seasons.empty }, 200, '{ season, placements, me }', ['404 NOT_FOUND']],
  ]],
];

const ACCESS_TEXT = {
  [A.NONE]: 'Public',
  [A.USER]: 'Bearer or session cookie',
  [A.DELETED_OK]: 'Bearer or session cookie (also while deletion is pending)',
  [A.OPTIONAL]: 'Public (a session, if sent, is checked)',
  [A.COOKIE]: 'Session cookie + CSRF',
};

/** Flattened route list: { method, path, access, summary, input, success, response, errors, group }. */
const ROUTES = GROUPS.flatMap(([group, , rows]) => rows.map(([method, routePath, access, summary, input, success, response, errors]) =>
  ({ group, method, path: routePath, access, summary, input, success, response, errors })));

/** JSON Schema of a zod schema as the client sends it (before transforms). */
function jsonSchema(schema) {
  const { $schema, ...rest } = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
  return rest;
}

/** One-line description of an object schema's fields for the markdown table. */
function fields(schema) {
  if (!schema) return '';
  const json = jsonSchema(schema);
  const shape = json.properties || json.anyOf?.[0]?.properties;
  if (!shape) return json.anyOf ? 'one of several shapes (see openapi.yaml)' : '';
  const required = new Set(json.required || json.anyOf?.[0]?.required || []);
  const names = Object.keys(shape);
  return names.length ? names.map((name) => (required.has(name) ? `\`${name}\`` : `\`${name}?\``)).join(', ') : '*empty object*';
}

/** Markdown for docs/API.md. */
function markdown() {
  const lines = [
    '# API reference',
    '',
    '<!-- Generated by server/scripts/api-docs.js — edit the route table there, then run `node scripts/api-docs.js`. -->',
    '',
    `Base URL: \`http://127.0.0.1:4000\` locally, your HTTPS origin in production. Every route is listed`,
    'below; the machine-readable version with full request schemas is [openapi.yaml](openapi.yaml).',
    '',
    '## Conventions',
    '',
    '- **JSON only.** Request bodies are `application/json` (16 KiB limit, 512 KiB for `/api/runs`).',
    '  Unknown fields are rejected (`400 INVALID_INPUT`); `?` marks optional fields below.',
    '- **Authentication.** `Authorization: Bearer <accessToken>` (mobile app) or the `__Host-tr_session`',
    '  cookie (browsers). Cookie-authenticated writes also need a trusted `Origin` and `X-CSRF-Token`.',
    '  See [AUTH.md](AUTH.md).',
    '- **Errors.** Every error is `{ "error": { "code": "UPPER_SNAKE", "message": "Plain English." } }`.',
    '  Common to all authenticated routes: `400 INVALID_INPUT`, `401 UNAUTHORIZED`, `403 ACCOUNT_SUSPENDED`,',
    '  `403 ACCOUNT_DELETED`, `429 RATE_LIMITED`, `500 INTERNAL_ERROR`. Route-specific codes are listed per route.',
    '- **Pagination.** Lists that can grow without bound take `limit` and an opaque `cursor` and return',
    '  `nextCursor` (`null` on the last page). Ranked leaderboards page by `offset` (a rank window).',
    '  Small bounded collections (gear ≤ 50, team members ≤ 50, sessions, identities) are returned whole.',
    '- **Idempotency.** `PUT`/`DELETE` on sub-resources (kudos, follow, block) are idempotent. Run',
    '  recording uses client-generated keys (`clientRunId`, `batchKey`, `eventId`); a replay returns the',
    '  original result, a different payload under the same key is `409 IDEMPOTENCY_CONFLICT`.',
    '- **Headers.** Every response has `X-Request-Id` (quote it in bug reports) and `Cache-Control: no-store`',
    '  on personal data. Rate-limited routes send `RateLimit` / `RateLimit-Policy` (IETF draft-8).',
    '- **Functional endpoints.** `/login`, `/refresh`, `/logout`, `/verify-email/*`, `/password/*`, run',
    '  `/pause`, `/resume`, `/finish`, `/end-stale`, `/teams/join`, `/teams/leave` and the gear `/retire`,',
    '  `/restore` actions are verbs on purpose: they are state transitions with side effects, not CRUD on',
    '  a resource. They are all `POST`.',
    '',
    '| Access | Meaning |',
    '| --- | --- |',
    ...Object.entries(ACCESS_TEXT).map(([key, text]) => `| \`${key}\` | ${text} |`),
    '',
  ];
  for (const [group, description, rows] of GROUPS) {
    lines.push(`## ${group}`, '', description, '', '| Method | Path | Access | Input | Success | Response | Errors |', '| --- | --- | --- | --- | --- | --- | --- |');
    for (const [method, routePath, access, summary, input, success, response, errors] of rows) {
      const inputText = [input.query && `query: ${fields(input.query)}`, input.body && `body: ${fields(input.body)}`].filter(Boolean).join('<br>') || '—';
      lines.push(`| \`${method}\` | \`${routePath}\`<br>${summary} | \`${access}\` | ${inputText} | ${success} | \`${response}\` | ${errors.join(', ') || '—'} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** OpenAPI 3.1 document. */
function openapi() {
  const paths = {};
  for (const route of ROUTES) {
    const params = [...route.path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({ name, in: 'path', required: true, schema: { type: 'string' } }));
    const query = route.input.query ? jsonSchema(route.input.query) : null;
    for (const [name, schema] of Object.entries(query?.properties || {})) {
      params.push({ name, in: 'query', required: (query.required || []).includes(name), schema });
    }
    const operation = {
      tags: [route.group],
      summary: route.summary,
      ...(params.length ? { parameters: params } : {}),
      ...(route.input.body ? { requestBody: { required: true, content: { 'application/json': { schema: jsonSchema(route.input.body) } } } } : {}),
      responses: {
        [route.success]: { description: route.response },
        ...Object.fromEntries(route.errors.map((error) => [error.split(' ')[0], { description: error, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }])),
        default: { description: 'Error envelope', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
      },
      ...(route.access === A.NONE ? { security: [] } : route.access === A.COOKIE ? { security: [{ sessionCookie: [] }] } : {}),
    };
    paths[route.path] = { ...(paths[route.path] || {}), [route.method.toLowerCase()]: operation };
  }
  return {
    openapi: '3.1.0',
    info: { title: 'Territory Run API', version: API_VERSION, description: 'Generated by server/scripts/api-docs.js. See docs/API.md.' },
    servers: [{ url: 'http://127.0.0.1:4000' }],
    security: [{ bearerAuth: [] }, { sessionCookie: [] }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        sessionCookie: { type: 'apiKey', in: 'cookie', name: '__Host-tr_session' },
      },
      schemas: {
        Error: { type: 'object', required: ['error'], properties: { error: { type: 'object', required: ['code', 'message'],
          properties: { code: { type: 'string' }, message: { type: 'string' } } } } },
      },
    },
    paths,
  };
}

/** Minimal YAML writer (objects, arrays, scalars) so no YAML dependency is needed. */
function toYaml(value, indent = 0) {
  const pad = ' '.repeat(indent);
  const scalar = (v) => (typeof v === 'string' ? JSON.stringify(v) : v === null ? 'null' : String(v));
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    return value.map((item) => (item !== null && typeof item === 'object'
      ? `${pad}-\n${toYaml(item, indent + JSON_INDENT)}` : `${pad}- ${scalar(item)}`)).join('\n');
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value);
    if (!entries.length) return '{}';
    return entries.map(([key, item]) => {
      const name = /^[A-Za-z_$][\w$-]*$/.test(key) ? key : JSON.stringify(key);
      if (item !== null && typeof item === 'object' && (Array.isArray(item) ? item.length : Object.keys(item).length)) {
        return `${pad}${name}:\n${toYaml(item, indent + JSON_INDENT)}`;
      }
      return `${pad}${name}: ${item !== null && typeof item === 'object' ? toYaml(item) : scalar(item)}`;
    }).join('\n');
  }
  return pad + scalar(value);
}

/** Both generated files. */
function outputs() {
  return {
    [path.join(DOCS_DIR, 'API.md')]: `${markdown()}\n`,
    [path.join(DOCS_DIR, 'openapi.yaml')]: `# Generated by server/scripts/api-docs.js — do not edit by hand.\n${toYaml(openapi())}\n`,
  };
}

if (require.main === module) {
  const check = process.argv.includes('--check');
  let stale = false;
  for (const [file, content] of Object.entries(outputs())) {
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (current === content) continue;
    if (check) { stale = true; console.error(`${path.relative(process.cwd(), file)} is out of date. Run: node scripts/api-docs.js`); }
    else { fs.writeFileSync(file, content); console.log(`wrote ${path.relative(process.cwd(), file)}`); }
  }
  process.exitCode = stale ? 1 : 0;
}

module.exports = { ROUTES, GROUPS, openapi, outputs };

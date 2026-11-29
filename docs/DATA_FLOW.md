# Data flow

Source of truth: PostgreSQL on the server. The only data the phone owns until the server acknowledges it
is the native encrypted run journal (points, pause/resume controls, events) and the signed-in session
vault. Everything else on screen is fetched per page load (`useResource`, no persistent client cache) and
re-fetched on mount or Retry. Counts and rankings are derived by SQL at read time.

Client layers: page -> `api-client.js` (one 401 refresh + one replay, 15 s timeout, no cookies, native HTTP on
Android) -> Express route (`auth` middleware, zod validation) -> service (one transaction, per-account
advisory lock) -> Postgres -> JSON -> page. Errors are `{error:{code,message}}`; `friendlyMessage` shows them.

## Storage map
| Data | Where | Survives app kill | Owner of truth |
| --- | --- | --- | --- |
| Access + refresh token | encrypted vault (`auth-session-v2`) | yes | server `auth_tokens` (hash only) |
| Run points, controls, events | native encrypted journal | yes | journal until acked, then server |
| Start intent (clientRunId) | native journal | yes | server run row once created |
| Splits and laps of the live run | localStorage `tr.run.live` (per run id) | yes, UI only | derived from recorder distance |
| Run prefs (auto-pause, cues) | localStorage | yes | device |
| Next-run setup (pace target, workout id, route id) | localStorage `tr.run.setup` | yes | device |
| Plan bound to the live run (pace target, workout steps + current step, route copy) | localStorage `tr.run.plan` (per run id) | yes, cleared when the run ends | device; pace target also in `runs.run_signals` |
| Interval workout templates (max 20) | localStorage `tr.workouts.v1` | yes | device only, never uploaded |
| Planned routes (max 20, waypoints + cell ids) | localStorage `tr.routes.<userId>` | yes | device only; the server only computes the cell chain |
| Live-loss banner cursor | localStorage `tr.run.liveLoss` (per run id) | yes | `run_hexes` |
| Health Connect opt-in, enabled time, ids written | localStorage `tr.health` | yes | device; records live in Health Connect |
| Unread badge count | memory, polled every 60 s | no | `notifications` |
| Page data (map, feed, stats, teams) | memory per page | no | database |

## Sign up and login
```mermaid
sequenceDiagram
  UI->>API client: register/login
  API client->>Server: POST /api/auth/register|login (no token)
  Server->>DB: user, auth_tokens(hash), consents
  Server-->>API client: access JWT + refresh token
  API client->>Vault: rotate/store encrypted session
  Vault-->>UI: authenticated; pending work resumes
```
Offline: fails with NETWORK_UNAVAILABLE, nothing stored. Retry: register is not idempotent (duplicate email
returns a validation error); the user retries by hand. Errors surface through `friendlyMessage`.

## Token refresh
```mermaid
sequenceDiagram
  API client->>Server: request (access token)
  Server-->>API client: 401 UNAUTHORIZED
  API client->>Server: POST /api/auth/refresh (single flight)
  Server->>DB: rotate token family (grace window for lost replies)
  Server-->>API client: new pair
  API client->>Vault: rotate if revision unchanged
  API client->>Server: replay request once
```
Offline/timeout/429/5xx keep the stored session; only a 401 from refresh clears it and signs out. App kill
mid-refresh is covered by the server grace window for the previous refresh token.

## Start run
```mermaid
sequenceDiagram
  UI->>Controller: start()
  Controller->>Native: permissions, storage, intent (clientRunId)
  Controller->>Server: POST /api/runs (idempotent on clientRunId)
  Server->>DB: runs row ACTIVE
  Controller->>Native: start(run, serverTime)
```
Needs a connection by design (ONLINE_START_REQUIRED). If the native start fails after the server reserved the
run, the reservation is deleted, and the intent is kept if that delete cannot be sent. App kill before native
start: the intent replays the same clientRunId, so no duplicate run.

## Record offline, upload, pause/resume
```mermaid
sequenceDiagram
  Native->>Journal: append point/control (fsync)
  Controller->>Native: nextUpload() (inflight job persisted)
  Controller->>Server: POST /runs/:id/points|pause|resume|signals
  Server->>DB: runs, run_points (idempotent by batchKey / action id)
  Controller->>Native: acknowledge(response verified)
  Native->>Journal: advance uploadedSeq / controlAck
```
Offline: the job stays inflight; backoff 1 s to 60 s with jitter (Retry-After honoured); `syncDue` and app
resume re-trigger. App kill: the inflight job is re-sent unchanged; the server replays the stored result for the
same key and rejects a changed body (IDEMPOTENCY_CONFLICT). An ack that does not match the job
(`UploadAcknowledgement`) never advances the journal. Consent withdrawn (409 CONSENT_REQUIRED or
`recordingAllowed:false`) suspends recording and asks the user to upload or discard.
Poison jobs (run deleted elsewhere: 404/410): the queue keeps backing off, but Discard writes a local tombstone
and sends DELETE, which is idempotent, so the user always has an exit.

## Finish and territory claim
```mermaid
sequenceDiagram
  Controller->>Server: POST /runs/:id/finish (after all points acked)
  Server->>DB: lock account + run, verify points complete
  Server->>DB: anti-cheat -> run status VALID|FLAGGED
  Server->>DB: hex_ownership (one row per hex), run_hexes, user_stats, badges, notifications
  Server-->>Controller: run + newBadges
  Controller->>Native: acknowledge -> remove journal run
  Controller->>UI: DONE (lastFinished)
```
All in one transaction: a crash leaves either nothing or everything. A retried finish returns the stored run.
A FLAGGED run claims nothing and leaves `user_stats` untouched. Concurrent claims on one hex end with one owner
(primary key, sorted row locks, cooldown in the upsert WHERE).
Inside the same transaction, a runner whose cells were captured gets a HEX_LOST notification; if that runner is
recording (ACTIVE run started < 24 h ago) it is a live one (map target, push type HEX_LOST_LIVE), at most one per
60 s. While recording, the Run screen also polls `GET /territory/live-losses?since` every 30 s (online only) and
shows "N hexes just lost in <region>" at most once a minute. After a VALID finish, if the runner opted in, the phone
writes one running session + distance to Health Connect (Android 14+, `clientRecordId territory-run:<runId>`).

## Seasons
`node scripts/season.js end --name X` -> `closeSeason`: lock season, status ENDED, `season_scores` snapshot (one
row per opted-in runner with territory or runs), then one SEASON_ENDED notification per top-10 placement holder.
`GET /me/seasons/:id/result` recomputes placements from that snapshot; the phone draws the season card with the
Recap card renderer. Team territory (`GET /teams/me/territory`) is derived at read time from `hex_ownership` and
current `team_members`, never stored.

## Map view
`GET /api/territory/hexes?bbox` -> `territory/service` reads `hex_ownership` joined to privacy: `canView` decides whether
the owner is named (PRIVATE shows "Runner") and `home_hex` cells are hidden. No client cache; the map refetches
when the viewport settles. Offline shows an error state with Retry.

## Leaderboard
`GET /api/community/leaderboard` is computed per request: hexes from `hex_ownership`, distance/runs from VALID
runs in the period, only runners with `appear_on_leaderboards`, rank = RANK() with id tie-break. A privacy
change or a new claim shows on the next fetch. `season_scores` is never written live.

## Follow and notification
```mermaid
sequenceDiagram
  UI->>Server: PUT /api/users/:id/follow
  Server->>DB: follows (idempotent), notification (idempotent, name hidden if PRIVATE)
  UI->>Server: GET /api/me/notifications/unread-count (60 s, on tab change, on focus)
  Server-->>UI: unreadCount -> tab badge
```
The badge keeps its last value on failure. Opening the list marks read and calls `set`/`refresh` on the badge.

## Privacy change
`PATCH /api/me/privacy` writes `user_privacy_settings`. Nothing is copied: every read path (map, feed, profile,
leaderboard, search, team notices) calls `canView` or filters on the setting at read time, so the change applies
to the next request everywhere. Pages show the saved value from the response, not the optimistic one.

## Export and delete
```mermaid
sequenceDiagram
  UI->>Server: POST /api/me/export (needs fresh password)
  Server->>DB: export row; job builds AES-256-GCM file, 24 h expiry
  UI->>Server: GET status/download (key erased after expiry)
  UI->>Server: DELETE /api/me (password + confirmation)
  Server->>DB: one transaction under the account lock; admin_actions tombstoned
  UI->>Native: erase unsent journal (explicit confirmation) and clear vault
```
Delete on the phone: if unsent data exists the user must confirm erasing it; the native journal and the vault are
cleared only after the server confirms. Offline delete fails with a retryable error and leaves everything.

## Caches and derived values
| Value | Source | Refresh rule |
| --- | --- | --- |
| `user_stats` (total runs, distance, streaks, last run day) | written by `territory/claim.js` `updateStats` inside the finish transaction, VALID runs only | on each claimed run; never recomputed. Read paths: stats overview streak, badges. Lifetime runs/distance on the stats screen are NOT read from it but summed from `runs` |
| Current streak (API `streak.current`) | `user_stats.streak_days` | derived at read: 0 when `last_run_on` is older than yesterday (UTC); `best` is stored. Fixed in this review (was stale after a gap) |
| Leaderboards (all metrics, periods, scopes) | `hex_ownership`, `runs` | none stored; computed per request |
| Season info (active season, days left) | `seasons` (status ACTIVE and date window) | derived per request |
| `season_scores` | frozen end-of-season snapshot | read only by the API; written only by an admin/season-close job (none runs live) |
| Hexes held, territory counts | `hex_ownership` | per request |
| Badges and progress | derived from runs, `hex_ownership`, `user_stats` | evaluated at finish; progress derived per request; awards idempotent |
| Notification unread count | `notifications` | per request; client polls 60 s |
| Run distance, duration, route | `runs` row set at finish from accepted points | fixed at finish; run detail reads it |
| Run splits | `run_points` | computed per request |
| Personal records, history | `runs` | per request |
| Export file | built from live rows | single use, 24 h, then key erased |
| Rate limiters, mail queue | process memory | lost on restart (see DECISIONS) |
| Run points older than the retention window | purged by `runs/retention.js` hourly | summary stays on `runs` |

## Home-area privacy
Mobile "Hide my home area" (Settings > Privacy) takes one GPS fix, sends homeLat/homeLng/hideRadiusM to PATCH /api/me/privacy. The server converts to an H3 res-11 cell (user_privacy_settings.home_hex) and discards the coordinates; responses return only homeSet and hideRadiusM. The territory map hides the owner's cells within the radius from other runners; the owner sees all. Runs and routes are owner-only today; privacy.js hideHomeFromSegments is ready for any shared route view. The data export lists homeHex and hideRadiusM.

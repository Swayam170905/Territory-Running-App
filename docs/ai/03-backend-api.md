# Backend API

Node.js 22.12+, Express 5, plain JavaScript (no TypeScript), Prisma 6, PostgreSQL 16. Layout: `server/src/{auth,profile,runs,community,...}` each with routes/service/validation; `app.js` wires routes; `config.js` reads env; `index.js` boots. Tests: `server/api-tests`, `server/db-tests`; smoke: `npm run e2e:smoke --prefix server`.

## Route inventory (all under /api; verify in code before relying on it)
- Public/ops: GET /health /live /ready /releases/latest; GET /downloads/:file (APK).
- Auth (04): POST register login refresh logout google google/link verify-email/request|confirm password/forgot|reset|change; GET identities sessions; DELETE sessions/:id.
- Me/profile/privacy: GET /me, profile and privacy endpoints, GET /me/consents, POST /me/consents, POST /me/export, GET /me/export/:id, DELETE /me, GET users/:id/profile, PUT|DELETE users/:id/follow, GET me/followers|following.
- Runs: POST / (start), POST /:id/points, POST /:id/signals, POST /:id/finish, POST /:id/end-stale, GET / (history, filters, cursor), GET /:id, GET /:id/claim, DELETE /:id, GET me/run-splits/:id. Stats: GET me/stats/overview, records, recap?period=week|year (totals, active days, hexes captured, best run, streak; owner only), run-records/:id (records a run set vs earlier VALID runs), achievements. Streaks are derived from VALID undeleted runs.
- Home-area privacy: PATCH /me/privacy takes homeLat+homeLng (both or neither; null clears) and hideRadiusM in {100,200,500,1000}. Server converts to home_hex (H3 res 11); responses only carry homeSet and hideRadiusM. Helpers in profile/privacy.js (homeCentre, inHomeArea, hideHomeFromSegments); the map applies it, and any future shared route view MUST call hideHomeFromSegments for non-owners. Export includes homeHex/hideRadiusM.
- Territory: GET /territory/me, GET /territory/hexes (bbox, privacy-filtered), GET /territory/live-losses?since, POST /territory/route-plan.
- Seasons: GET me/seasons, GET me/seasons/:id/result. Season transitions only via `server/scripts/season.js`.
- Community: GET community/leaderboard|team-leaderboard|season|feed|search; teams: POST teams, POST teams/join|leave, GET teams/me, GET teams/me/members, GET teams/me/territory, DELETE teams/me/members/:id.
- Stats: GET me/stats/overview|records|achievements.
- Notifications: GET me/notifications, GET unread-count, POST :id/read, POST read-all.
- Admin: GET admin/users/:id/name-history (ADMIN only).

## Conventions
- Every route except health/live/ready, releases/latest, downloads and auth entry points requires a Bearer access token. Scope every read/write by the authenticated user; other people's ids give 404, not 403 (no existence leaks).
- Validate every input (type, range, length, enum) in the module's `validation.js`; reject unknown shapes with a 4xx using the existing error envelope in `app.js`. Never echo input back in errors.
- Caps: lists have a max page size (runs, territory 200, notifications 50, community lists). Never return unbounded arrays.
- Rate limits on auth, uploads and run points (see config). Request size limits on. Request ids on every response/log.
- Logs are structured and contain no PII, tokens, bodies or stack traces.
- Run finish = one transaction: validate -> flag or claim hexes -> stats -> badges -> notifications. Idempotent: repeating finish returns the same result.
- Privacy via `canView`/privacy helpers for any data about another runner. Leaderboards only rank runners with appear_on_leaderboards.
- Config only from env (`config.js`); production guards reject http CORS origins and loopback hosts. New env vars go in `.env.example` (placeholders) and docs/DEPLOYMENT.md.

## Performance targets
p95 < 300 ms for reads, < 500 ms for run point batches on a small instance; batch inserts (`createMany`); index-friendly filters; cache nothing that is user-private; compress JSON (gzip) in production; payloads small (select only fields the UI shows).

## Adding or changing an endpoint (checklist)
1. Does it need schema change? If yes STOP (02). 2. Validation + auth + scoping. 3. Service function with transaction where needed. 4. API tests: success, validation failure, anon 401, other-user 404, caps. 5. Update the inventory above and mobile api-client. 6. Keep export/delete flows correct.
- `GET /api/teams/me/activity?limit&cursor` (auth, team members only, 404 NO_TEAM): `{totals:{since,distanceM,hexes,activeMembers,memberCount},runs,nextCursor}`. Totals = this UTC week (Mon start) of VALID undeleted runs of current members; hexes = distinct cells captured/refreshed. Feed = recent valid runs, same cursor as the follow feed; members the viewer may not see (PRIVATE, or FOLLOWERS without a follow) appear as `A runner`, id null, no route.

## Social API (step 01, migration A)
All routes need a Bearer token, reject unknown fields (400 INVALID_INPUT), are rate limited per account (`KUDOS_/COMMENT_/REPORT_WRITE_LIMIT`, run edit and blocks use `PROFILE_WRITE_LIMIT`) and answer 404 (never 403) for anything the caller may not see. A run is visible to others only if it is VALID, undeleted, not `hiddenFromFeed`, the owner is active, there is no block either way, and the owner is PUBLIC or FOLLOWERS with an ACCEPTED follow (`social/access.js visibleRun`).
- Route preview: feed items and the owner's `GET /runs/:id` carry `routePreview:{w,h,segments:[[x,y,...]]}|null` (`runs/preview.js`): 0..100 integer grid, no lat/lng, max 48 points/4 segments. For other runners only when hide_route is off; home-area points removed, max(100 m, hide_radius_m) trimmed from both ends; null for short routes.
- `PATCH /runs/:id` `{title?,description?,perceivedEffort?(1..10|null),hiddenFromFeed?}` owner only, 409 while ACTIVE. Text is NFKC-normalised, trimmed, control/bidi/zero-width characters rejected, stored as plain text.
- `PUT|DELETE /runs/:id/kudos` idempotent, returns `{kudosCount,gaveKudos}`; own run 400. Feed, team activity, run history and run detail carry `social:{kudosCount,gaveKudos,commentCount}` (blocked runners not counted).
- `GET|POST /runs/:id/comments` (cursor, oldest first; PRIVATE profiles cannot comment: 403 PROFILE_PRIVATE; caps 50 per author and run, 500 per run), `DELETE /runs/:id/comments/:commentId` (author, or the run owner for any comment; text erased).
- `PUT|DELETE /users/:id/block`, `GET /me/blocks`: blocking removes follows both ways and kudos/comments between the pair; blocked pairs cannot see each other's profile, runs, comments, search results; boards show them as `Runner`.
- `POST /reports` `{targetType:RUN|COMMENT|USER,targetId,reason,note?}`: one open report per reporter and target (repeat = 200 no-op), max 50 open per reporter. Read by the owner from the database.
- Follow requests: `PUT /users/:id/follow` returns `{following,requested,status}`; FOLLOWERS profiles give PENDING, PUBLIC are instant. `GET /me/follow-requests`, `POST /me/follow-requests/:followerId/accept|decline` (decline deletes the row, requester is not told). `DELETE /users/:id/follow` also cancels a request.
- Notification hooks (`social/hooks.js`, ids only, run inside the transaction) are implemented in `notifications/social-hooks.js`: KUDOS (collapsed to one row per run per hour; later kudos update the count and make it unread), COMMENT (no comment text), FOLLOWER, FOLLOW_REQUEST, follow acceptance (FOLLOWER) and TEAM notices. PRIVATE runners are "A runner" with no id; blocked pairs never notify. `notify()` skips a type the recipient switched off.
- Notification rows have no payload column: the screen to open is a trailing marker in `body` (`\n§run|user|team:<uuid>`, `notifications/refs.js`) returned as `target:{kind,id}|null`; the marker never reaches clients as text or the export.
- `GET|PATCH /me/notification-preferences` (strict: `pushEnabled`, `hexLost kudos comment follower team challenge goal season`, `quietStartMin`+`quietEndMin` both set or both null (0..1439, different), `utcOffsetMin` -840..840; no row = defaults). `PUT /me/devices {token,appVersion,platform?}` (token moves to the caller if another account had it; max 5 per account), `POST /me/devices/unregister {token}` (own rows only). Writes use PROFILE_WRITE_LIMIT per account.
- Push (`notifications/push.js`): FCM HTTP v1 via global fetch and node:crypto, only when `FCM_SERVICE_ACCOUNT_FILE|JSON` is set; sent after the transaction commits (row polled until visible), skipped for read/quiet-hours/push-off/deleted accounts, dead tokens deleted, 30 pushes per account per hour. Export has `notificationSettings` and `pushDevices` (no tokens).
- Export has a `social` section (kudos given, own comments, blocks, follows, reports filed) and per-run `kudosReceived`; other runners' comment text is never exported.

## Gear (step 04)
`GET/POST /api/me/gear`, `PATCH/DELETE /api/me/gear/:id`, `POST /api/me/gear/:id/retire|restore`; assign with `PATCH /api/runs/:id {gearId|null}`. Mileage = start_distance_m + the owner's VALID undeleted runs with that gear_id (derived, never stored). Max 50 per user; writes limited by `GEAR_WRITE_LIMIT` (default 60 per 15 min). New runs get the default gear (latest tagged run's gear if unretired, else newest unretired). When mileage reaches retire_at_m a single GOAL notification is sent (target kind `gear`, honours the goal preference).

## Wider gap P1 (live losses, seasons, team territory, route plan, pace target)
All need a Bearer token, reject unknown fields/query keys (400 INVALID_INPUT), send `Cache-Control: no-store` and are limited per account (`FEATURE_READ_LIMIT` reads, `ROUTE_PLAN_LIMIT` previews). No schema change.
- `GET /territory/live-losses?since=<ISO>`: `{lost,region,cell,latestAt,since,serverTime,muted}` (`cell`: one of my own lost cells as an H3 string, lowest index, null when none; drives the Run-screen overtake mini-map) = cells of mine captured (run_hexes CAPTURED, prev_owner_id = me) by other runners' VALID runs since `since` (clamped to the last 6 h; more than 60 s in the future is 400). Never names the capturer. `muted` = hexLost preference off. Polled by the Run screen while recording.
- Live overtake push: in the finish transaction (`notifications/live-loss.js`), a victim with an ACTIVE run (started < 24 h) gets a HEX_LOST row titled "Territory lost while you run" with a `map` target; its push data type is `HEX_LOST_LIVE`. At most one live row per victim per 60 s (advisory lock + DB time); within the window the loss is still recorded in-app with no push. Preferences and quiet hours apply as for every push.
- `POST /territory/route-plan` `{waypoints:[{lat,lng}] 2..25}` (8 kb): `{cells:[{h3,status:mine|other|free|restricted}],distanceM,summary}`. Straight legs sampled every 10 m and snapped to res-11 cells, de-duplicated in order. Legs > 10 km 400 LEG_TOO_LONG; > 50 km or 3000 cells 400 ROUTE_TOO_LONG. Nothing is stored (routes live on the phone).
- `GET /teams/me/territory`: `{season,team:{id,name,colorHex,hexes,rank},members,board}`. Team hexes = hex_ownership rows held now by CURRENT members (opted in to leaderboards) and claimed inside the active season window, so leaving removes credit at once. 404 NO_TEAM; no active season = `season:null`, empty board.
- `GET /me/seasons` (last 10 ENDED, with my finalRank) and `GET /me/seasons/:id/result` (404 unless ENDED): `{season,participants,me:{hexesHeld,distanceM,runs,finalRank}|null,placements:[{metric,scope:global|region,regionName,rank,value}]}`. Only the caller's own result.
- Season close (`seasons/service.js closeSeason`, run by `scripts/season.js end`): locks the season, sets ENDED (endsAt = now if early), writes season_scores (final_rank by hexes then distance), and sends one SEASON_ENDED notification (`season` target) to each runner in the top 10 (competition ranking, ties share; zero never ranks) on hexes, distance or runs, overall or in their home region. Idempotent (already ENDED = no-op).
- `POST /runs` accepts optional `paceTarget:{minSecPerKm,maxSecPerKm}` (integers 120..1200, min < max), stored in run_signals and returned as `paceTarget` on run DTOs. Export includes `seasonResults`.

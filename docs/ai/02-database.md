# Database

PostgreSQL 16, Prisma 6 (exact versions in server/package.json). Source of truth: `server/prisma/schema.prisma` and the ER diagram. 38 tables (30 + migration A + migration B + migration C, owner-approved 2026-11-27). Migration C adds goals, challenges and challenge_participants; gear is deferred (no new schema yet).

## Tables (by area)
- Identity: `users`, `auth_identities`, `auth_tokens`, `login_attempts`, `devices`, `display_name_history`
- Privacy/consent: `user_privacy_settings`, `user_consents`, `data_exports`
- Runs: `runs`, `run_points`, `run_flags`, `run_hexes`
- Territory: `hex_ownership` (exactly one row per hex), `restricted_zones`, `restricted_zone_hexes`, `regions`, `region_cells`
- Social: `follows` (status ACCEPTED|PENDING), `teams`, `team_members`, `run_kudos`, `run_comments` (soft delete: text replaced by `[deleted]`), `user_blocks`, `content_reports` (no FK on `target_id`; reporter SET NULL)
- Game: `seasons`, `season_scores` (frozen end-of-season snapshot, never written live), `user_stats` (documented cache), `badges`, `user_badges`, `game_settings`
- Ops: `notifications`, `notification_preferences`, `admin_actions`, `app_releases`

## Enums
SystemRole RUNNER|ADMIN; TokenKind REFRESH|PASSWORD_RESET|EMAIL_VERIFY; AuthProvider PASSWORD|GOOGLE; ProfileVisibility PUBLIC|FOLLOWERS|PRIVATE; ConsentType LOCATION|TERMS|PRIVACY; ExportStatus PENDING|READY|FAILED; TeamRole CAPTAIN|MEMBER; SeasonStatus UPCOMING|ACTIVE|ENDED; BadgeCriteria TOTAL_DISTANCE|HEX_COUNT|STREAK_DAYS|RUN_COUNT; RunStatus UPLOADING|PENDING|VALID|FLAGGED|REJECTED|ACTIVE|PENDING_VALIDATION; HexOutcome CAPTURED|REFRESHED|ON_COOLDOWN|RESTRICTED; FlagReason SPEED_LIMIT|GPS_JUMP|VEHICLE_PATTERN|MOCK_LOCATION|RESTRICTED_ZONE|USER_REPORT; FlagStatus OPEN|DISMISSED|CONFIRMED; NotificationType HEX_LOST|RUN_VALIDATED|RUN_FLAGGED|BADGE_EARNED|SEASON_ENDED|SYSTEM; FollowStatus ACCEPTED|PENDING; ReportTarget RUN|COMMENT|USER; ReportReason SPAM|HARASSMENT|INAPPROPRIATE|CHEATING|OTHER; ReportStatus OPEN|REVIEWED|DISMISSED.

## Migration A (20261127000000_social_basics)
- `runs`: `title` varchar(80), `description` text (CHECK <= 500), `perceived_effort` smallint (CHECK 1..10), `hidden_from_feed` bool default false; title/body CHECKs trim spaces, tabs and newlines. `runs.gear_id` arrives with migration C.
- Indexes: `follows(followee_id)`, partial `runs(started_at) WHERE status='VALID' AND deleted_at IS NULL`, `users(lower(display_name) text_pattern_ops)` (hand-written, not in Prisma), `run_kudos(user_id,created_at)`, `run_comments(run_id,created_at,id)`.
- `follows.status` defaults ACCEPTED, so every earlier follow stays accepted. A PENDING row grants NO view rights: every "does X follow Y" query must filter `status='ACCEPTED'`.
- Cascades: deleting a user or run removes kudos, comments and blocks. `content_reports` is erased by the deletion service (reports about the account, its runs and comments; notes of reports it filed are cleared).

## Invariants
- Counts (hexes held, leaderboards, totals) are DERIVED by query at read time. No new counter columns beyond `user_stats` and `season_scores`.
- One owner per hex. Claims are transactional and concurrency-safe (conditional upsert); proven by the concurrent-claim SQL test. Never weaken it.
- `runs.ended_at > started_at` is a DB CHECK. Finish is idempotent.
- Cascading delete of a user removes their data; export and deletion flows must keep working when you add anything.
- Distances in metres, durations in seconds, timestamps UTC `timestamptz`, coordinates WGS84. Convert only at the edge (UI).
- Stats day/month buckets are UTC today (no stored time zone). Say so in UI copy if it matters.

## Working rules
- Use Prisma for CRUD; raw SQL only for hot or atomic paths (claims, leaderboards) and always parameterised.
- Every list query: explicit `select`, stable order, cursor or capped pagination, no N+1 (batch with `in`/joins).
- Test DB is disposable and distinct from DATABASE_URL/DIRECT_URL; tests refuse a populated DB; recreate with `node scripts/reset-test-databases.js api` (see server README). Local Postgres: `scripts/local-postgres.sh start`. The bare `.local/postgres16/bin/psql` has a broken library path; use Prisma or the helper scripts.
- Seed is transactional and idempotent. No fake runs.
- Migrations: never edit an applied migration. New change = new migration + backup + owner approval + DB tests.

## Migration C (20261129000000_challenges and 20261128000000_goals) - approved and built
- Migration `20261128000000_goals` added `goals` table with GoalMetric (DISTANCE/RUNS/HEXES) and GoalPeriod (WEEK/MONTH/YEAR); unique active goal per (user, metric, period) via partial unique index; progress derived at read time from VALID runs in current period using owner's utc_offset; GOAL notification once per goal when completed; existing GOAL enum from step 03.
- Migration `20261129000000_challenges` added `challenges` table (title varchar(80) CHECK, description varchar(500) CHECK, metric GoalMetric, target_value > 0 CHECK, ends_at > starts_at CHECK, team_id FK CASCADE, created_by FK SET NULL) and `challenge_participants` table (PK (challenge_id, user_id); CASCADE); indexes on challenge_id and user_id; progress derived from VALID runs in challenge window; team-only access; export lists own challenges; deletion erases participations; creator link cleared; leaderboard respects appear_on_leaderboards, privacy, follows, blocks, deletion, ranks and paging; tests PASS (227/227 API, 35/35 mobile).
- Gear is still deferred: the proposal listed `gear` and `runs.gear_id`, but owner approval for migration C covered only tables/columns/indexes/enum values listed there; gear was intentionally left out of both applied migrations.

## Schema proposals (the rest NOT approved)
Draft these in `docs/SCHEMA_PROPOSAL.md` when task T14 runs: gear (user_id, name, start distance, retired) + runs.gear_id; clubs; kudos/comments; notification_preferences (user_id, type, enabled); device_tokens (push); notification enum values FOLLOWER and TEAM_EVENT. For each: purpose, columns/types, FK/cascade, indexes, privacy impact, export/delete impact, migration plan, tests, rollback.

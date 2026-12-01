# Database quality review

Branch `feat/pre-launch`, December 2026. Scope: verify normalization, harden constraints and indexes, document the database, with **additive migrations only**. Nothing was committed and nothing was applied to Neon. Full detail lives in [docs/DATABASE.md](docs/DATABASE.md); measured plans in [docs/EXPLAIN.md](docs/EXPLAIN.md).

## Summary

| Area | Result |
|---|---|
| Normal forms | 35 of 39 tables BCNF; 4 at 2NF with written reasons (`auth_tokens`, `hex_ownership`, `display_name_history`, `data_exports`). No 2NF violations. |
| New migrations (3) | `20261202000000_schema_comments`, `20261202000100_schema_checks`, `20261202000200_fk_index_gaps` (plus P1's `20261201000000_fk_indexes`) |
| `COMMENT ON` | **221**: 39 tables + 182 columns (every nullable column explains its NULL) |
| CHECK constraints added | **30** (guarded: skipped, not failed, if existing rows violate them) |
| NOT NULL promotions | **0**: all 52 nullable columns carry meaning for NULL (documented) |
| Indexes added | 2 (`team_members_team_id_idx`, `data_exports_user_id_idx`); 0 dropped. All 45 foreign keys now indexed |
| Tests | db `npm test` **66/66** (was 56; +10 quality tests), `test:api` **297/297**, `e2e:smoke` 20/20, mobile lint + build pass |
| Migrations proven on | an empty database **and** a seeded one (2,000 users, 30,000 runs, 101,017 hexes): all 30 CHECKs, 221 comments and both indexes applied, none skipped |

## 1. Normal form of every table

All 39 tables are in 1NF (atomic typed columns; `runs.run_signals` is an opaque JSONB value, see below). No table has a partial-key dependency.

| # | Table | Candidate keys | Normal form | Why |
|---|---|---|---|---|
| 1 | `users` | id; username; email; lower(email); profile_name_key(display_name) | **BCNF** | Every non-key attribute depends on the whole key; all determinants (id, username, email, name key) are candidate keys. |
| 2 | `auth_identities` | id; (provider, provider_subject) | **BCNF** | email_at_signup and last_used_at depend on the identity row only. |
| 3 | `auth_tokens` | id; token_hash | **2NF** | `family_id → user_id` holds (a session family belongs to one user) but family_id is not a key. Kept on purpose, see denormalizations. |
| 4 | `user_privacy_settings` | user_id | **BCNF** | 1:1 with users; one key, no other determinant. |
| 5 | `teams` | id; name; invite_code | **BCNF** | Three keys, each determines the rest. |
| 6 | `team_members` | user_id | **BCNF** | user_id is the key (one team per user); team_id and role depend only on it. |
| 7 | `follows` | (follower_id, followee_id) | **BCNF** | status and created_at describe the edge. |
| 8 | `badges` | id; code | **BCNF** | name, criteria, threshold depend on the badge. |
| 9 | `user_badges` | (user_id, badge_id) | **BCNF** | awarded_at is the only non-key attribute. |
| 10 | `seasons` | id; name | **BCNF** | Dates and status depend on the season. |
| 11 | `season_scores` | (season_id, user_id) | **BCNF** | final_rank is a frozen snapshot of a ranking, not a function of the row, so no FD. See denormalizations. |
| 12 | `user_stats` | user_id | **BCNF** | Table is BCNF; its *content* is derived from runs (cache). See denormalizations. |
| 13 | `runs` | id; (user_id, client_run_id) | **BCNF** | duration_s is moving time (pauses excluded), so it is not `ended_at − started_at`; no FD among non-keys. run_signals is an opaque JSONB value. |
| 14 | `run_kudos` | (run_id, user_id) | **BCNF** | created_at only. |
| 15 | `run_comments` | id | **BCNF** | All attributes describe the comment. |
| 16 | `user_blocks` | (blocker_id, blocked_id) | **BCNF** | created_at only. |
| 17 | `content_reports` | id | **BCNF** | (target_type, target_id) is polymorphic with no FK by design; no FD between non-keys. |
| 18 | `run_points` | id; (run_id, seq) | **BCNF** | Sample attributes depend on the sample. |
| 19 | `run_flags` | id | **BCNF** | All attributes describe the flag. |
| 20 | `hex_ownership` | h3_index | **2NF** | `run_id → owner_id` (a run has one runner) with run_id not a key. Kept on purpose, see denormalizations. |
| 21 | `run_hexes` | (run_id, h3_index) | **BCNF** | outcome and prev_owner_id describe this run/cell event. See denormalizations. |
| 22 | `restricted_zones` | id; name | **BCNF** | reason, active depend on the zone. |
| 23 | `restricted_zone_hexes` | (zone_id, h3_index) | **BCNF** | All-key relation. |
| 24 | `regions` | id; name | **BCNF** | city depends on the region. |
| 25 | `region_cells` | (region_id, parent_h3) | **BCNF** | All-key relation. |
| 26 | `devices` | id; fcm_token | **BCNF** | user_id, platform, app_version describe the device registration. |
| 27 | `notifications` | id | **BCNF** | All attributes describe the notification. |
| 28 | `admin_actions` | id | **BCNF** | Append-only; no FD between non-keys. target_id is polymorphic. |
| 29 | `login_attempts` | id | **BCNF** | No FD between non-keys. |
| 30 | `game_settings` | key | **BCNF** | value and description depend on the key. |
| 31 | `app_releases` | id; version_code | **BCNF** | All attributes describe the release. |
| 32 | `display_name_history` | id | **2NF** | `display_name → name_key` and `changed_at → reserved_until`, both pinned by CHECK constraints so they cannot diverge. See denormalizations. |
| 33 | `user_consents` | id | **BCNF** | Append-only ledger row. |
| 34 | `data_exports` | id | **2NF** | `created_at → expires_at` pinned by CHECK data_exports_expiry_check (created_at + 24 h). See denormalizations. |
| 35 | `notification_preferences` | user_id | **BCNF** | 1:1 with users. |
| 36 | `goals` | id | **BCNF** | Partial unique (user, metric, period) WHERE active is a business rule on a subset, not a key of the table. |
| 37 | `gear` | id | **BCNF** | All attributes describe the gear. |
| 38 | `challenges` | id | **BCNF** | All attributes describe the challenge. |
| 39 | `challenge_participants` | (challenge_id, user_id) | **BCNF** | joined_at and completed_at describe the participation. |

Deliberate denormalizations (rationale and the invariant that keeps each consistent are in DATABASE.md): `user_stats` (rebuildable cache), `season_scores` (frozen snapshot), `runs.run_signals` JSONB, `run_hexes.prev_owner_id` (history), `hex_ownership.owner_id` beside `run_id`, `auth_tokens.user_id` beside `family_id`, CHECK-pinned derived columns in `display_name_history` and `data_exports`.

## 2. CHECK constraints added (30)

`runs_h3_resolution_check`, `runs_app_version_check`, `user_privacy_hide_radius_check`, `user_privacy_home_hex_check`, `user_stats_nonnegative_check`, `user_stats_best_streak_check`, `season_scores_values_check`, `season_scores_rank_check`, `hex_ownership_h3_index_check`, `run_hexes_h3_index_check`, `restricted_zone_hexes_h3_index_check`, `region_cells_parent_h3_check`, `run_flags_resolved_state_check`, `devices_platform_check`, `devices_fcm_token_check`, `notifications_title_check`, `teams_name_check`, `teams_color_hex_check`, `teams_invite_code_check`, `app_releases_version_code_check`, `app_releases_version_name_check`, `app_releases_sha256_check`, `app_releases_apk_url_check`, `challenge_participants_completion_check`, `gear_name_check`, `regions_name_check`, `restricted_zones_name_check`, `admin_actions_action_check`, `game_settings_key_check`, `login_attempts_ip_check`.

Most of the rules you listed (`distance_m`, `duration_s`, `perceived_effort 1–10`, `started_at < ended_at`) **already existed** as CHECKs from earlier migrations, so they were not re-added. Rejected or deferred candidates, with reasons, are in DATABASE.md (*CHECK constraint audit*).

Two fixtures that wrote invalid data directly through Prisma/SQL (bypassing the API) were corrected because the new CHECKs rightly rejected them: team invite codes outside `[A-Z2-9]` / lower-case colours in `api-tests/challenge-cases.js`, `api-tests/profile-cases.js` and `db-tests/database.test.js`.

## 3. Index-to-query mapping

Hot queries: profile/session lookup, following feed, leaderboard, hex viewport, territory of a user, run history. The full index → query table (every secondary index, and the duplicate/prefix decisions) is in DATABASE.md (*Index audit*). One prefix pair found (`goals_user_id_idx` vs the partial unique index) and kept because the partial index cannot serve unfiltered listing. The automated FK test found two gaps the earlier catalogue query missed (partial indexes were counted as coverage): fixed by `20261202000200_fk_index_gaps`.

## 4. EXPLAIN ANALYZE summary (101,017 hexes, 30,000 runs, 2,000 users, PostgreSQL 16.15, laptop)

| Query | Time | Plan |
|---|---|---|
| Profile/session lookup | 0.02 ms | `users_pkey`, `auth_tokens_family_id_idx` |
| Following feed (page 1) | 0.6 ms | `follows_pkey` → `runs_user_id_started_at_idx`; block checks via `user_blocks` |
| Leaderboard, distance, week | 1.9 ms | `runs_valid_started_at_idx` |
| Leaderboard, hexes, all-time | 9.8 ms | full aggregate of `hex_ownership` (linear in cells) |
| Hex viewport (2 km box) | 13.3 ms | `hex_ownership_pkey` range scans |
| Territory count / page (user with 20k cells) | 1.1 ms / 9.2 ms | `owner_id_claimed_at_idx` / backward `hex_ownership_pkey` scan with filter |
| Run history page 1 / 2 | 0.02 / 0.01 ms | `runs_user_id_client_run_id_key` / `runs_user_id_started_at_idx` |

No hot query needs a new index today. Watch items with thresholds (not implemented): `(owner_id, h3_index DESC)` for users beyond ~50k cells; per-owner counter or short cache for the hexes leaderboard around 1M cells; a descending partial index for run history. Regenerate with `cd server && node scripts/explain-hot-queries.js` (uses the throw-away database `territory_explain_test`, never a real database).

## 5. Data-type findings

- VARCHAR limits are all deliberate. One looseness: `users.display_name VARCHAR(60)` vs the authoritative CHECK of 3–24 characters (shrinking the type is not additive; CHECK governs).
- TEXT columns are genuinely unbounded or CHECK-bounded; five are candidates for length caps (`notifications.body`, `run_flags.details`, `restricted_zones.reason`, `admin_actions.note`, `auth_tokens.user_agent`) once real maximums are measured on Neon.
- BIGINT: required for H3 indexes and `run_points.id`; harmless but not strictly needed for `login_attempts.id`, `user_consents.id`, `user_stats.total_dist_m`, `season_scores.distance_m`.
- `run_signals` JSONB shape is documented.
- Corrections made while reading: `users.deletion_at` is never written by the API (account deletion is an immediate hard delete); its column comment says so.

## 6. Operational decisions (details in DATABASE.md)

Soft vs hard delete per table; `run_points` partitioning plan (monthly `RANGE (recorded_at)` at > ~100 M rows / ~50 GB, not needed now); isolation (everything READ COMMITTED + explicit locks; the hex-claim `FOR UPDATE` in globally ascending order plus the primary key is sufficient); row-level security **not** adopted (single API role, explicit ownership checks, pooled connections); Neon backups (free plan: 6 h restore window, 1 snapshot; Launch 7 days; Scale 30 days) with a PITR procedure and a 3-step export / new project / import drill.

## 7. Quality gates added

`server/db-tests/db-quality-cases.js` (10 tests): FK indexes, `created_at`, `updated_at` (ratcheted known gaps), enum-like columns, nullable-name rule, every `@@index` exists, table and nullable-column comments, migration idempotence, guarded-CHECK skip behaviour, new CHECKs reject bad rows. Rules for contributors are in `docs/CODE_PRACTICES.md` (*Database design rules*).

## 8. Deferred / for the owner to decide

1. **`updated_at` on `teams`, `runs`, `goals`, `gear`, `challenges`.** You asked for the test to assert it; adding a column plus touch trigger is beyond an additive CHECK/COMMENT/index, so the test records these as `KNOWN_UPDATED_AT_GAPS` (and fails when one is added without updating the list). Say the word and I will write the migration.
2. Length-cap CHECKs on five TEXT columns (above), pending real maximums from Neon.
3. `run_flags` resolver/resolution consistency CHECK, with the future admin resolve endpoint.
4. Upgrade Neon to a plan with a 7-day restore window before real users; take a snapshot before applying these migrations.
5. `users_email_key` and `users_email_lower_key` are equivalent today; both kept (defence in depth).
6. Flaky pre-existing API tests (not touched): `ITEM-12` (last-character swap can be a no-op) and `GOAL-08` (asserts a JSON dump contains no `77`, which random UUIDs occasionally do).

## 9. Apply to Neon (owner; not run by me)

```bash
# 0. Safety net (free plan restore window is only 6 h): Neon console -> Branches -> production -> Create snapshot.
cd server
export DATABASE_URL='<neon pooled url>'
export DIRECT_URL='<neon direct (non-pooled) url>'

npx prisma migrate status       # expect 4 pending (fk_indexes from P1 + the 3 below), none failed
npx prisma migrate deploy       # watch for "Skipped <constraint>" NOTICE lines (a skipped CHECK = existing rows violate it)
npx prisma migrate status       # expect: Database schema is up to date

# Verify: all 30 CHECKs present (expect 0 rows) -> query in docs/DATABASE.md ("CHECK constraint audit")
# Verify: comments and indexes
psql "$DIRECT_URL" -c "SELECT count(*) FILTER (WHERE objsubid=0) AS table_comments, count(*) FILTER (WHERE objsubid>0) AS column_comments FROM pg_description d JOIN pg_class c ON c.oid=d.objoid WHERE c.relnamespace='public'::regnamespace AND c.relkind='r';"   # expect 39 / 182
psql "$DIRECT_URL" -c "SELECT indexname FROM pg_indexes WHERE indexname IN ('team_members_team_id_idx','data_exports_user_id_idx','hex_ownership_run_id_idx');"   # expect 3 rows
```

# Schema proposal: social, goals and gear (task T14)

Status: PROPOSAL ONLY. Nothing here is built. The schema stays frozen until the owner approves each migration below (approve all, or strike items). Everything is additive: new nullable columns, new tables, new enum values. No existing column or table changes meaning and no data is rewritten.

Facts checked in server/prisma/schema.prisma: 30 tables today; `devices` (FCM token) and `user_privacy_settings.home_hex` / `hide_radius_m` already exist, so push tokens and privacy zones need NO new schema. `runs` has no title, description or effort column. `notifications` has a fixed enum.

## Migration A: social basics (build first)
| Change | Detail |
| --- | --- |
| runs + columns | `title varchar(80) null`, `description text null` (app limit 500), `perceived_effort smallint null CHECK 1..10`, `hidden_from_feed boolean default false`, `gear_id uuid null` (added in C) |
| `run_kudos` | `run_id uuid`, `user_id uuid`, `created_at`; PK (run_id, user_id); both FK ON DELETE CASCADE; index (user_id, created_at) |
| `run_comments` | `id uuid pk`, `run_id`, `user_id`, `body varchar(500)`, `created_at`, `deleted_at null`; FK CASCADE; index (run_id, created_at, id) |
| `user_blocks` | `blocker_id`, `blocked_id`, `created_at`; PK (blocker_id, blocked_id); CHECK blocker <> blocked; CASCADE |
| `content_reports` | `id`, `reporter_id` (SET NULL), `target_type` enum RUN/COMMENT/USER, `target_id uuid`, `reason` enum, `note varchar(300) null`, `status` enum OPEN/REVIEWED/DISMISSED, `created_at` |
| `follows.status` | enum `ACCEPTED` / `PENDING`, default ACCEPTED (existing rows stay accepted). Lets a FOLLOWERS profile approve requests (SECURITY_REVIEW #5) |
| indexes | `follows(followee_id)`, partial `runs(started_at) WHERE status='VALID' AND deleted_at IS NULL`, `users(lower(display_name) text_pattern_ops)` for search |

Why moderation tables are in A: Google Play requires apps with user-generated content (comments) to offer report and block. Comments must not ship without them.

## Migration B: notifications and push
| Change | Detail |
| --- | --- |
| enum `NotificationType` | add `KUDOS`, `COMMENT`, `FOLLOWER`, `FOLLOW_REQUEST`, `TEAM`, `CHALLENGE`, `GOAL` |
| `notification_preferences` | `user_id pk`, `push_enabled bool default true`, one bool per type (hex_lost, kudos, comment, follower, team, challenge, goal, season), `quiet_start_min smallint null`, `quiet_end_min smallint null`, `utc_offset_min smallint default 330` |
Push tokens use the existing `devices` table.

## Migration C: goals, challenges, gear
| Change | Detail |
| --- | --- |
| `goals` | `id`, `user_id`, `metric` enum DISTANCE/RUNS/HEXES, `period` enum WEEK/MONTH/YEAR, `target_value int`, `created_at`, `archived_at null`; unique active goal per (user, metric, period). Progress is DERIVED from runs at read time, like leaderboards |
| `challenges` | `id`, `title varchar(80)`, `description`, `metric`, `target_value`, `starts_at`, `ends_at`, `team_id null` (team-only challenge), `created_by null` (admin), `created_at` |
| `challenge_participants` | `challenge_id`, `user_id`, `joined_at`, `completed_at null`; PK (challenge_id, user_id); CASCADE. Progress derived |
| `gear` | `id`, `user_id`, `name varchar(60)`, `brand varchar(40) null`, `kind` enum SHOES, `start_distance_m int default 0`, `retire_at_m int null`, `retired_at null`, `created_at`; `runs.gear_id` FK ON DELETE SET NULL. Mileage derived |

## Needs NO schema (derived at read time)
Personal-record timeline and "new PR" moment, streaks, weekly and yearly recap cards, team activity feed and team totals, personal heatmap, privacy zones (existing `home_hex`), training-load score.

## Rules every migration must follow
- Privacy: every new read path uses `canView`; blocked users never see each other's runs, kudos or comments; comments by a deleted user are erased (cascade); data export includes the user's own kudos, comments, goals and gear; deletion tests extended.
- Table count tests (`30 tables`) and the independent contract tests are updated in the same change; migrations apply to an empty database and to a copy of current data; new enums values added in their own migration step.
- Rate limits on kudos, comments and reports; body length enforced in the database CHECK and the API.
- No secrets or PII in logs; notification text never names a PRIVATE runner.

## Decisions for the owner
1. Approve A, B, C (or list items to drop). Suggested: A and B now, C after A is on phones.
2. Follow requests: default ACCEPTED keeps today's behaviour for PUBLIC profiles; FOLLOWERS profiles require approval. OK?
3. Comments visibility: same audience as the run. OK?
4. Admin tooling for reports: for launch, reports are read from the database by the owner. Acceptable for a campus-size launch?

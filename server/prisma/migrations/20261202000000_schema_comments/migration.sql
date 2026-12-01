-- Schema documentation as database metadata (COMMENT ON TABLE / COLUMN).
-- Additive and idempotent: COMMENT overwrites any previous text. No data or structure changes.

COMMENT ON TABLE "users" IS 'One row per account. Source of identity; deleting a user cascades to all personal data (see account deletion in docs/DATABASE.md).';
COMMENT ON COLUMN "users"."username" IS 'Internal handle (u_ + 28 hex chars), never shown to other users. Unique.';
COMMENT ON COLUMN "users"."email" IS 'Login email, always lower-case (CHECK users_email_lowercase_check) and unique.';
COMMENT ON COLUMN "users"."password_hash" IS 'scrypt hash (legacy bcrypt rows exist). NULL for Google-only accounts.';
COMMENT ON COLUMN "users"."display_name" IS 'Public name, 3-24 chars; uniqueness is on profile_name_key(display_name), not on the raw text.';
COMMENT ON COLUMN "users"."avatar_id" IS 'Index into the 12 built-in avatars (0-11).';
COMMENT ON COLUMN "users"."avatar_color" IS 'One of five brand colours (CHECK users_avatar_color_check).';
COMMENT ON COLUMN "users"."preferred_units" IS 'Distance display unit: km or mi.';
COMMENT ON COLUMN "users"."bio" IS 'Free-text profile bio, max 140 chars.';
COMMENT ON COLUMN "users"."home_region_id" IS 'Optional region the runner calls home; SET NULL if the region is deleted.';
COMMENT ON COLUMN "users"."role" IS 'RUNNER or ADMIN. Admin actions are written to admin_actions.';
COMMENT ON COLUMN "users"."verified_at" IS 'When the email address was verified; NULL means unverified.';
COMMENT ON COLUMN "users"."deletion_at" IS 'Reserved deletion marker; no API path sets it (account deletion hard-deletes the row at once). Every read path still treats non-NULL as a deleted account.';
COMMENT ON COLUMN "users"."suspended_at" IS 'Set by an admin to suspend the account; NULL means active.';

COMMENT ON TABLE "auth_identities" IS 'Sign-in methods linked to a user (PASSWORD, GOOGLE). One row per provider/subject pair.';
COMMENT ON COLUMN "auth_identities"."provider" IS 'Identity provider: PASSWORD or GOOGLE.';
COMMENT ON COLUMN "auth_identities"."provider_subject" IS 'Provider-side stable user id (Google sub claim); for PASSWORD the user id.';
COMMENT ON COLUMN "auth_identities"."email_at_signup" IS 'Email the provider reported when the identity was linked; kept for audit only.';
COMMENT ON COLUMN "auth_identities"."last_used_at" IS 'Last successful sign-in with this identity.';

COMMENT ON TABLE "auth_tokens" IS 'Refresh tokens (rotating, grouped in families) and one-time email-verification / password-reset tokens. Only SHA-256 hashes are stored.';
COMMENT ON COLUMN "auth_tokens"."kind" IS 'REFRESH, EMAIL_VERIFY or PASSWORD_RESET.';
COMMENT ON COLUMN "auth_tokens"."token_hash" IS 'SHA-256 hex digest of the token; the plain token is never stored. Unique.';
COMMENT ON COLUMN "auth_tokens"."expires_at" IS 'Hard expiry; compared with the database clock.';
COMMENT ON COLUMN "auth_tokens"."used_at" IS 'Set when the token is consumed (refresh rotation or single use).';
COMMENT ON COLUMN "auth_tokens"."family_id" IS 'Session id shared by every rotation of one refresh token; required for REFRESH, NULL otherwise (CHECK).';
COMMENT ON COLUMN "auth_tokens"."revoked_at" IS 'Set when the session or token is revoked (logout, reuse detection, password change).';
COMMENT ON COLUMN "auth_tokens"."replaced_by_id" IS 'The refresh token that replaced this one at rotation; self-reference with NO ACTION.';
COMMENT ON COLUMN "auth_tokens"."user_agent" IS 'Client user agent at issue time, for the sessions list.';
COMMENT ON COLUMN "auth_tokens"."ip_hash" IS 'Salted hash of the client IP; the raw IP is never stored here.';
COMMENT ON COLUMN "auth_tokens"."grace_replayed_at" IS 'Set when a just-rotated token was replayed inside the short grace window instead of triggering reuse detection.';

COMMENT ON TABLE "user_privacy_settings" IS 'Per-user privacy and consent state, one row per user.';
COMMENT ON COLUMN "user_privacy_settings"."hide_route" IS 'When true other users never see this runner route geometry.';
COMMENT ON COLUMN "user_privacy_settings"."home_hex" IS 'Resolution-11 H3 cell of the runner home; territory within hide_radius_m of it is hidden from others. NULL = not set.';
COMMENT ON COLUMN "user_privacy_settings"."hide_radius_m" IS 'Radius in metres around home_hex that is hidden from others; the API offers 100, 200, 500 or 1000, the database accepts 1-100000.';
COMMENT ON COLUMN "user_privacy_settings"."consent_at" IS 'When location consent was last accepted.';
COMMENT ON COLUMN "user_privacy_settings"."terms_version" IS 'Version string of the terms accepted with consent_at.';
COMMENT ON COLUMN "user_privacy_settings"."profile_visibility" IS 'PUBLIC, FOLLOWERS or PRIVATE. Defaults to PRIVATE.';
COMMENT ON COLUMN "user_privacy_settings"."appear_on_leaderboards" IS 'Opt-in to leaderboards. Defaults to false.';

COMMENT ON TABLE "teams" IS 'Running teams. Hard-deleted when the last member leaves.';
COMMENT ON COLUMN "teams"."name" IS 'Unique team name, max 50 chars.';
COMMENT ON COLUMN "teams"."color_hex" IS 'Team colour as #RRGGBB, upper-case.';
COMMENT ON COLUMN "teams"."invite_code" IS 'Unique 6-12 char join code from the alphabet A-Z2-9.';

COMMENT ON TABLE "team_members" IS 'Team membership. user_id is the primary key: a user belongs to at most one team.';
COMMENT ON COLUMN "team_members"."role" IS 'CAPTAIN or MEMBER; exactly one CAPTAIN per team (partial unique index).';
COMMENT ON COLUMN "team_members"."joined_at" IS 'When the user joined the team.';

COMMENT ON TABLE "follows" IS 'Directed follow edge follower -> followee. A follow request stays PENDING for private profiles until accepted.';
COMMENT ON COLUMN "follows"."status" IS 'ACCEPTED or PENDING (awaiting the followee approval).';

COMMENT ON TABLE "badges" IS 'Catalogue of badges that can be earned. Seeded, rarely changes.';
COMMENT ON COLUMN "badges"."code" IS 'Stable machine code, unique (for example RUN_COUNT_10).';
COMMENT ON COLUMN "badges"."description" IS 'Optional player-facing explanation of how to earn the badge.';
COMMENT ON COLUMN "badges"."criteria" IS 'What is measured: TOTAL_DISTANCE, HEX_COUNT, STREAK_DAYS or RUN_COUNT.';
COMMENT ON COLUMN "badges"."threshold" IS 'Value at which the badge is awarded; must be positive.';

COMMENT ON TABLE "user_badges" IS 'Badges a user has earned (join table user x badge).';
COMMENT ON COLUMN "user_badges"."awarded_at" IS 'When the badge was awarded.';

COMMENT ON TABLE "seasons" IS 'Competitive seasons. At most one ACTIVE season at a time (partial unique index).';
COMMENT ON COLUMN "seasons"."name" IS 'Unique season name.';
COMMENT ON COLUMN "seasons"."starts_at" IS 'Season start (inclusive).';
COMMENT ON COLUMN "seasons"."ends_at" IS 'Season end; must be after starts_at.';
COMMENT ON COLUMN "seasons"."status" IS 'UPCOMING, ACTIVE or ENDED.';

COMMENT ON TABLE "season_scores" IS 'Frozen end-of-season snapshot per user. Written once when a season ends; live standings are computed at read time.';
COMMENT ON COLUMN "season_scores"."hexes_held" IS 'Hexes the user held when the season ended.';
COMMENT ON COLUMN "season_scores"."distance_m" IS 'Valid distance run during the season, in metres.';
COMMENT ON COLUMN "season_scores"."final_rank" IS '1-based final rank.';

COMMENT ON TABLE "user_stats" IS 'Derived per-user counters (cache). Rebuildable from runs; updated in the same transaction that finishes a valid run.';
COMMENT ON COLUMN "user_stats"."total_runs" IS 'Count of finished valid runs.';
COMMENT ON COLUMN "user_stats"."total_dist_m" IS 'Total valid distance in metres.';
COMMENT ON COLUMN "user_stats"."streak_days" IS 'Current consecutive-day streak.';
COMMENT ON COLUMN "user_stats"."best_streak" IS 'Longest streak ever; never below streak_days.';
COMMENT ON COLUMN "user_stats"."last_run_on" IS 'UTC date of the most recent counted run; drives streak maths.';

COMMENT ON TABLE "runs" IS 'One recorded run. Soft-deleted via deleted_at; hard-deleted only with the account.';
COMMENT ON COLUMN "runs"."user_id" IS 'Owner of the run.';
COMMENT ON COLUMN "runs"."client_run_id" IS 'Idempotency key generated by the app; unique per user so retries never duplicate a run.';
COMMENT ON COLUMN "runs"."started_at" IS 'Run start as reported by the device.';
COMMENT ON COLUMN "runs"."ended_at" IS 'Run end; NULL only while status is ACTIVE.';
COMMENT ON COLUMN "runs"."distance_m" IS 'Distance in metres (>= 0).';
COMMENT ON COLUMN "runs"."duration_s" IS 'Moving duration in seconds; NULL only while ACTIVE.';
COMMENT ON COLUMN "runs"."route_polyline" IS 'Simplified encoded polyline kept after raw GPS points expire.';
COMMENT ON COLUMN "runs"."h3_resolution" IS 'H3 resolution used for territory (11).';
COMMENT ON COLUMN "runs"."status" IS 'Lifecycle: ACTIVE -> UPLOADING/PENDING_VALIDATION -> VALID, FLAGGED or REJECTED (PENDING is legacy).';
COMMENT ON COLUMN "runs"."mock_gps" IS 'True if the device reported mock-location use.';
COMMENT ON COLUMN "runs"."app_version" IS 'App version that recorded the run.';
COMMENT ON COLUMN "runs"."run_signals" IS 'JSONB of device and anti-cheat signals (recordingState, summary, sequenceGaps, paceTarget, ...); shape documented in docs/DATABASE.md; always a JSON object.';
COMMENT ON COLUMN "runs"."deleted_at" IS 'Soft-delete marker; NULL means the run is live.';
COMMENT ON COLUMN "runs"."title" IS 'Optional user title, 1-80 chars after trimming.';
COMMENT ON COLUMN "runs"."description" IS 'Optional user description, max 500 chars.';
COMMENT ON COLUMN "runs"."perceived_effort" IS 'Optional 1-10 effort rating.';
COMMENT ON COLUMN "runs"."hidden_from_feed" IS 'When true the run is excluded from followers feeds.';
COMMENT ON COLUMN "runs"."gear_id" IS 'Optional gear used; SET NULL if the gear is deleted.';

COMMENT ON TABLE "run_kudos" IS 'Kudos (likes) on runs; one per user per run.';

COMMENT ON TABLE "run_comments" IS 'Comments on runs. Soft-deleted via deleted_at so thread counts stay stable.';
COMMENT ON COLUMN "run_comments"."body" IS 'Comment text, 1-500 chars after trimming.';
COMMENT ON COLUMN "run_comments"."deleted_at" IS 'Soft-delete marker; NULL means visible.';

COMMENT ON TABLE "user_blocks" IS 'Block edge blocker -> blocked. Blocks hide each party from the other in both directions.';

COMMENT ON TABLE "content_reports" IS 'User reports about a run, comment or user, awaiting moderator review.';
COMMENT ON COLUMN "content_reports"."reporter_id" IS 'Reporting user; SET NULL if that account is deleted.';
COMMENT ON COLUMN "content_reports"."target_type" IS 'RUN, COMMENT or USER.';
COMMENT ON COLUMN "content_reports"."target_id" IS 'Id of the reported object; polymorphic, so no foreign key.';
COMMENT ON COLUMN "content_reports"."reason" IS 'SPAM, HARASSMENT, INAPPROPRIATE, CHEATING or OTHER.';
COMMENT ON COLUMN "content_reports"."note" IS 'Optional reporter note, max 300 chars.';
COMMENT ON COLUMN "content_reports"."status" IS 'OPEN, REVIEWED or DISMISSED.';

COMMENT ON TABLE "run_points" IS 'Raw GPS samples of a run. Deleted after POINT_RETENTION_DAYS; the run keeps its summary and polyline.';
COMMENT ON COLUMN "run_points"."seq" IS '0-based sample order within the run; unique with run_id.';
COMMENT ON COLUMN "run_points"."lat" IS 'Latitude in degrees, -90..90.';
COMMENT ON COLUMN "run_points"."lng" IS 'Longitude in degrees, -180..180.';
COMMENT ON COLUMN "run_points"."recorded_at" IS 'Device timestamp of the sample.';
COMMENT ON COLUMN "run_points"."accuracy_m" IS 'Horizontal accuracy in metres (>= 0).';
COMMENT ON COLUMN "run_points"."speed_mps" IS 'Device-reported speed in m/s; NULL when unavailable.';
COMMENT ON COLUMN "run_points"."provider" IS 'Location provider: gps, network, fused, passive or unknown.';
COMMENT ON COLUMN "run_points"."is_mock" IS 'Mock-location flag reported by the device; NULL = not reported (older clients).';

COMMENT ON TABLE "run_flags" IS 'Anti-cheat and moderation flags raised against a run.';
COMMENT ON COLUMN "run_flags"."zone_id" IS 'Restricted zone that triggered the flag, if any; SET NULL if the zone is deleted.';
COMMENT ON COLUMN "run_flags"."reason" IS 'Why the run was flagged.';
COMMENT ON COLUMN "run_flags"."details" IS 'Free-text detail for moderators.';
COMMENT ON COLUMN "run_flags"."status" IS 'OPEN, DISMISSED or CONFIRMED.';
COMMENT ON COLUMN "run_flags"."reporter_id" IS 'Reporting user for USER_REPORT flags; SET NULL on account deletion.';
COMMENT ON COLUMN "run_flags"."resolver_id" IS 'Admin who resolved the flag; SET NULL on account deletion.';
COMMENT ON COLUMN "run_flags"."resolved_at" IS 'When the flag was resolved; NULL while OPEN.';

COMMENT ON TABLE "hex_ownership" IS 'Current owner of each claimed H3 cell. One row per cell (primary key h3_index). The hottest table; history lives in run_hexes.';
COMMENT ON COLUMN "hex_ownership"."h3_index" IS 'Resolution-11 H3 index stored as BIGINT (handled as BigInt in Node).';
COMMENT ON COLUMN "hex_ownership"."owner_id" IS 'Current owner; row is deleted if the owner is deleted.';
COMMENT ON COLUMN "hex_ownership"."run_id" IS 'Run that made the current claim.';
COMMENT ON COLUMN "hex_ownership"."claimed_at" IS 'When the current owner claimed the cell.';
COMMENT ON COLUMN "hex_ownership"."cooldown_until" IS 'Cell cannot be captured by someone else before this instant.';

COMMENT ON TABLE "run_hexes" IS 'Append-only history of what each run did to each cell, including the previous owner.';
COMMENT ON COLUMN "run_hexes"."h3_index" IS 'H3 cell (no foreign key by design: ownership rows can be replaced).';
COMMENT ON COLUMN "run_hexes"."outcome" IS 'CAPTURED, REFRESHED, ON_COOLDOWN or RESTRICTED.';
COMMENT ON COLUMN "run_hexes"."prev_owner_id" IS 'Owner before this run captured the cell; deliberately no foreign key so history survives account deletion.';

COMMENT ON TABLE "restricted_zones" IS 'Areas where claiming is disallowed (for example private property).';
COMMENT ON COLUMN "restricted_zones"."name" IS 'Unique zone name.';
COMMENT ON COLUMN "restricted_zones"."reason" IS 'Why the zone is restricted.';
COMMENT ON COLUMN "restricted_zones"."active" IS 'Inactive zones are ignored by the claim logic.';

COMMENT ON TABLE "restricted_zone_hexes" IS 'H3 cells covered by a restricted zone.';
COMMENT ON COLUMN "restricted_zone_hexes"."h3_index" IS 'Resolution-11 H3 index as BIGINT.';

COMMENT ON TABLE "regions" IS 'Named play areas used for the home-region picker and regional leaderboards.';
COMMENT ON COLUMN "regions"."name" IS 'Unique region name.';
COMMENT ON COLUMN "regions"."city" IS 'City the region belongs to.';

COMMENT ON TABLE "region_cells" IS 'Resolution-7 parent H3 cells that make up a region.';
COMMENT ON COLUMN "region_cells"."parent_h3" IS 'Resolution-7 H3 index as BIGINT.';

COMMENT ON TABLE "devices" IS 'Push-notification devices registered by users.';
COMMENT ON COLUMN "devices"."fcm_token" IS 'Firebase Cloud Messaging token; unique, moves to the newest user on re-register.';
COMMENT ON COLUMN "devices"."platform" IS 'Device platform (ANDROID).';
COMMENT ON COLUMN "devices"."app_version" IS 'App version at last registration.';
COMMENT ON COLUMN "devices"."last_seen_at" IS 'Last time this device registered or refreshed its token.';

COMMENT ON TABLE "notifications" IS 'In-app notification inbox.';
COMMENT ON COLUMN "notifications"."type" IS 'Notification category (HEX_LOST, KUDOS, ...).';
COMMENT ON COLUMN "notifications"."title" IS 'Short headline, max 100 chars.';
COMMENT ON COLUMN "notifications"."body" IS 'Optional body text.';
COMMENT ON COLUMN "notifications"."read_at" IS 'When the user read it; NULL means unread.';

COMMENT ON TABLE "admin_actions" IS 'Append-only audit log of admin actions. UPDATE/DELETE/TRUNCATE are rejected by trigger; account deletion redacts personal references.';
COMMENT ON COLUMN "admin_actions"."admin_id" IS 'Admin who acted; deliberately no foreign key so the log survives deletion.';
COMMENT ON COLUMN "admin_actions"."action" IS 'Machine action name.';
COMMENT ON COLUMN "admin_actions"."target_type" IS 'Kind of object acted on (open vocabulary).';
COMMENT ON COLUMN "admin_actions"."target_id" IS 'Id of the object acted on; polymorphic.';
COMMENT ON COLUMN "admin_actions"."note" IS 'Optional free-text note.';

COMMENT ON TABLE "login_attempts" IS 'Sign-in attempts for rate limiting and lock-out. No foreign keys; purged by email on account deletion.';
COMMENT ON COLUMN "login_attempts"."email" IS 'Email entered (lower-case); may not match any account.';
COMMENT ON COLUMN "login_attempts"."ip_address" IS 'Client IP as text (IPv4 or IPv6, max 45 chars).';
COMMENT ON COLUMN "login_attempts"."success" IS 'Whether the attempt succeeded.';

COMMENT ON TABLE "game_settings" IS 'Key/value tuning knobs for the game rules (cooldowns, accuracy limits, ...). Read at claim time.';
COMMENT ON COLUMN "game_settings"."key" IS 'Setting name, primary key.';
COMMENT ON COLUMN "game_settings"."value" IS 'Setting value as text; parsed by the application.';
COMMENT ON COLUMN "game_settings"."description" IS 'What the setting does.';

COMMENT ON TABLE "app_releases" IS 'Registered Android APK releases served by the download endpoint.';
COMMENT ON COLUMN "app_releases"."version_code" IS 'Android versionCode; unique and increasing.';
COMMENT ON COLUMN "app_releases"."version_name" IS 'Human version, for example 1.0.1.';
COMMENT ON COLUMN "app_releases"."apk_url" IS 'Where the APK is served from.';
COMMENT ON COLUMN "app_releases"."sha256" IS 'Lower-case hex SHA-256 of the APK file.';
COMMENT ON COLUMN "app_releases"."changelog" IS 'Optional release notes.';
COMMENT ON COLUMN "app_releases"."is_active" IS 'Only active releases are offered for update.';
COMMENT ON COLUMN "app_releases"."published_at" IS 'When the release was registered.';

COMMENT ON TABLE "display_name_history" IS 'Append-only history of display names; old names stay reserved for 30 days so they cannot be impersonated.';
COMMENT ON COLUMN "display_name_history"."display_name" IS 'The name that was used.';
COMMENT ON COLUMN "display_name_history"."name_key" IS 'Normalised uniqueness key (profile_name_key).';
COMMENT ON COLUMN "display_name_history"."changed_at" IS 'When the name was changed away from.';
COMMENT ON COLUMN "display_name_history"."reserved_until" IS 'End of the reservation (changed_at + 720 hours).';

COMMENT ON TABLE "user_consents" IS 'Append-only consent ledger (location, terms, privacy). The latest row per type is the current state.';
COMMENT ON COLUMN "user_consents"."type" IS 'LOCATION, TERMS or PRIVACY.';
COMMENT ON COLUMN "user_consents"."version" IS 'Document version the user responded to.';
COMMENT ON COLUMN "user_consents"."accepted" IS 'true = accepted, false = withdrawn.';

COMMENT ON TABLE "data_exports" IS 'GDPR-style data export jobs. At most one PENDING/READY export per user.';
COMMENT ON COLUMN "data_exports"."status" IS 'PENDING, READY or FAILED.';
COMMENT ON COLUMN "data_exports"."encryption_key" IS '32-byte AES key for the export file; deleted with the row.';
COMMENT ON COLUMN "data_exports"."expires_at" IS 'created_at + 24 hours; expired exports are deleted.';
COMMENT ON COLUMN "data_exports"."completed_at" IS 'When the job finished; NULL while PENDING.';

COMMENT ON TABLE "notification_preferences" IS 'Per-user push and quiet-hours preferences.';
COMMENT ON COLUMN "notification_preferences"."push_enabled" IS 'Master switch for push notifications.';
COMMENT ON COLUMN "notification_preferences"."hex_lost" IS 'Notify when a cell is captured.';
COMMENT ON COLUMN "notification_preferences"."kudos" IS 'Notify on kudos.';
COMMENT ON COLUMN "notification_preferences"."comment" IS 'Notify on comments.';
COMMENT ON COLUMN "notification_preferences"."follower" IS 'Notify on new followers and requests.';
COMMENT ON COLUMN "notification_preferences"."team" IS 'Notify on team events.';
COMMENT ON COLUMN "notification_preferences"."challenge" IS 'Notify on challenge events.';
COMMENT ON COLUMN "notification_preferences"."goal" IS 'Notify on goal milestones.';
COMMENT ON COLUMN "notification_preferences"."season" IS 'Notify when a season ends.';
COMMENT ON COLUMN "notification_preferences"."quiet_start_min" IS 'Quiet hours start, minutes after local midnight (0-1439); NULL with quiet_end_min = no quiet hours.';
COMMENT ON COLUMN "notification_preferences"."quiet_end_min" IS 'Quiet hours end, minutes after local midnight (0-1439).';
COMMENT ON COLUMN "notification_preferences"."utc_offset_min" IS 'Device UTC offset in minutes (-840..840) used to place quiet hours.';

COMMENT ON TABLE "goals" IS 'Personal distance, run-count or hex goals per period. Archived rather than deleted.';
COMMENT ON COLUMN "goals"."metric" IS 'DISTANCE, RUNS or HEXES.';
COMMENT ON COLUMN "goals"."period" IS 'WEEK, MONTH or YEAR.';
COMMENT ON COLUMN "goals"."target_value" IS 'Positive target in metric units (metres, runs or hexes).';
COMMENT ON COLUMN "goals"."archived_at" IS 'Set when replaced or removed; at most one non-archived goal per user, metric and period.';

COMMENT ON TABLE "gear" IS 'Shoes a runner tracks mileage for. Hard-deleted; runs keep their data (gear_id SET NULL).';
COMMENT ON COLUMN "gear"."name" IS 'Display name, max 60 chars.';
COMMENT ON COLUMN "gear"."brand" IS 'Optional brand, max 40 chars.';
COMMENT ON COLUMN "gear"."kind" IS 'Gear type (SHOES).';
COMMENT ON COLUMN "gear"."start_distance_m" IS 'Distance already on the gear before tracking, metres.';
COMMENT ON COLUMN "gear"."retire_at_m" IS 'Optional distance at which to suggest retiring the gear.';
COMMENT ON COLUMN "gear"."retired_at" IS 'Set when retired.';

COMMENT ON TABLE "challenges" IS 'Time-boxed distance, run-count or hex challenges, optionally scoped to a team.';
COMMENT ON COLUMN "challenges"."title" IS 'Headline, 1-80 chars.';
COMMENT ON COLUMN "challenges"."description" IS 'Optional detail, max 500 chars.';
COMMENT ON COLUMN "challenges"."metric" IS 'DISTANCE, RUNS or HEXES.';
COMMENT ON COLUMN "challenges"."target_value" IS 'Positive target in metric units.';
COMMENT ON COLUMN "challenges"."starts_at" IS 'Window start.';
COMMENT ON COLUMN "challenges"."ends_at" IS 'Window end; after starts_at.';
COMMENT ON COLUMN "challenges"."team_id" IS 'Team the challenge is limited to; NULL = open to everyone.';
COMMENT ON COLUMN "challenges"."created_by" IS 'Creator; SET NULL if that account is deleted.';

COMMENT ON TABLE "challenge_participants" IS 'Users who joined a challenge.';
COMMENT ON COLUMN "challenge_participants"."joined_at" IS 'When the user joined.';
COMMENT ON COLUMN "challenge_participants"."completed_at" IS 'When the user reached the target; NULL while in progress.';

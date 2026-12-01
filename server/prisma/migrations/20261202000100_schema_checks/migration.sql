-- Additional CHECK constraints for rules that were enforced only in the API layer.
-- Additive. Each constraint is added only if (a) it does not exist yet and (b) no existing row violates it;
-- if rows violate it the migration RAISEs a NOTICE and skips that constraint (backlog item in docs/DATABASE.md).
-- Re-running is safe. After deploy, run the verification query in docs/DATABASE.md to confirm all are present.
-- No column is changed to NOT NULL: every nullable column has a meaning for NULL (see docs/DATABASE.md, NOT NULL audit).

-- H3 resolutions are 0-15 (the app uses 11).
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'runs_h3_resolution_check' AND conrelid = 'public.runs'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "runs" WHERE NOT (h3_resolution BETWEEN 0 AND 15) OR (h3_resolution BETWEEN 0 AND 15) IS NULL) THEN
        RAISE NOTICE 'Skipped runs_h3_resolution_check: existing rows in runs violate it';
    ELSE
        ALTER TABLE "runs" ADD CONSTRAINT "runs_h3_resolution_check" CHECK (h3_resolution BETWEEN 0 AND 15);
    END IF;
END
$$;

-- app_version is never blank.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'runs_app_version_check' AND conrelid = 'public.runs'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "runs" WHERE NOT (char_length(btrim(app_version)) >= 1) OR (char_length(btrim(app_version)) >= 1) IS NULL) THEN
        RAISE NOTICE 'Skipped runs_app_version_check: existing rows in runs violate it';
    ELSE
        ALTER TABLE "runs" ADD CONSTRAINT "runs_app_version_check" CHECK (char_length(btrim(app_version)) >= 1);
    END IF;
END
$$;

-- Sanity bound (1 m to 100 km); the API narrows it to 100, 200, 500 or 1000 m.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_privacy_hide_radius_check' AND conrelid = 'public.user_privacy_settings'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "user_privacy_settings" WHERE NOT (hide_radius_m BETWEEN 1 AND 100000) OR (hide_radius_m BETWEEN 1 AND 100000) IS NULL) THEN
        RAISE NOTICE 'Skipped user_privacy_hide_radius_check: existing rows in user_privacy_settings violate it';
    ELSE
        ALTER TABLE "user_privacy_settings" ADD CONSTRAINT "user_privacy_hide_radius_check" CHECK (hide_radius_m BETWEEN 1 AND 100000);
    END IF;
END
$$;

-- H3 indexes are positive 63-bit values.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_privacy_home_hex_check' AND conrelid = 'public.user_privacy_settings'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "user_privacy_settings" WHERE NOT (home_hex IS NULL OR home_hex > 0) OR (home_hex IS NULL OR home_hex > 0) IS NULL) THEN
        RAISE NOTICE 'Skipped user_privacy_home_hex_check: existing rows in user_privacy_settings violate it';
    ELSE
        ALTER TABLE "user_privacy_settings" ADD CONSTRAINT "user_privacy_home_hex_check" CHECK (home_hex IS NULL OR home_hex > 0);
    END IF;
END
$$;

-- Counters never go negative.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_stats_nonnegative_check' AND conrelid = 'public.user_stats'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "user_stats" WHERE NOT (total_runs >= 0 AND total_dist_m >= 0 AND streak_days >= 0 AND best_streak >= 0) OR (total_runs >= 0 AND total_dist_m >= 0 AND streak_days >= 0 AND best_streak >= 0) IS NULL) THEN
        RAISE NOTICE 'Skipped user_stats_nonnegative_check: existing rows in user_stats violate it';
    ELSE
        ALTER TABLE "user_stats" ADD CONSTRAINT "user_stats_nonnegative_check" CHECK (total_runs >= 0 AND total_dist_m >= 0 AND streak_days >= 0 AND best_streak >= 0);
    END IF;
END
$$;

-- Best streak is never below the current streak.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_stats_best_streak_check' AND conrelid = 'public.user_stats'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "user_stats" WHERE NOT (best_streak >= streak_days) OR (best_streak >= streak_days) IS NULL) THEN
        RAISE NOTICE 'Skipped user_stats_best_streak_check: existing rows in user_stats violate it';
    ELSE
        ALTER TABLE "user_stats" ADD CONSTRAINT "user_stats_best_streak_check" CHECK (best_streak >= streak_days);
    END IF;
END
$$;

-- Snapshot values are non-negative.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'season_scores_values_check' AND conrelid = 'public.season_scores'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "season_scores" WHERE NOT (hexes_held >= 0 AND distance_m >= 0) OR (hexes_held >= 0 AND distance_m >= 0) IS NULL) THEN
        RAISE NOTICE 'Skipped season_scores_values_check: existing rows in season_scores violate it';
    ELSE
        ALTER TABLE "season_scores" ADD CONSTRAINT "season_scores_values_check" CHECK (hexes_held >= 0 AND distance_m >= 0);
    END IF;
END
$$;

-- Ranks are 1-based.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'season_scores_rank_check' AND conrelid = 'public.season_scores'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "season_scores" WHERE NOT (final_rank >= 1) OR (final_rank >= 1) IS NULL) THEN
        RAISE NOTICE 'Skipped season_scores_rank_check: existing rows in season_scores violate it';
    ELSE
        ALTER TABLE "season_scores" ADD CONSTRAINT "season_scores_rank_check" CHECK (final_rank >= 1);
    END IF;
END
$$;

-- H3 indexes are positive 63-bit values.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hex_ownership_h3_index_check' AND conrelid = 'public.hex_ownership'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "hex_ownership" WHERE NOT (h3_index > 0) OR (h3_index > 0) IS NULL) THEN
        RAISE NOTICE 'Skipped hex_ownership_h3_index_check: existing rows in hex_ownership violate it';
    ELSE
        ALTER TABLE "hex_ownership" ADD CONSTRAINT "hex_ownership_h3_index_check" CHECK (h3_index > 0);
    END IF;
END
$$;

-- H3 indexes are positive 63-bit values.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'run_hexes_h3_index_check' AND conrelid = 'public.run_hexes'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "run_hexes" WHERE NOT (h3_index > 0) OR (h3_index > 0) IS NULL) THEN
        RAISE NOTICE 'Skipped run_hexes_h3_index_check: existing rows in run_hexes violate it';
    ELSE
        ALTER TABLE "run_hexes" ADD CONSTRAINT "run_hexes_h3_index_check" CHECK (h3_index > 0);
    END IF;
END
$$;

-- H3 indexes are positive 63-bit values.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'restricted_zone_hexes_h3_index_check' AND conrelid = 'public.restricted_zone_hexes'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "restricted_zone_hexes" WHERE NOT (h3_index > 0) OR (h3_index > 0) IS NULL) THEN
        RAISE NOTICE 'Skipped restricted_zone_hexes_h3_index_check: existing rows in restricted_zone_hexes violate it';
    ELSE
        ALTER TABLE "restricted_zone_hexes" ADD CONSTRAINT "restricted_zone_hexes_h3_index_check" CHECK (h3_index > 0);
    END IF;
END
$$;

-- H3 indexes are positive 63-bit values.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'region_cells_parent_h3_check' AND conrelid = 'public.region_cells'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "region_cells" WHERE NOT (parent_h3 > 0) OR (parent_h3 > 0) IS NULL) THEN
        RAISE NOTICE 'Skipped region_cells_parent_h3_check: existing rows in region_cells violate it';
    ELSE
        ALTER TABLE "region_cells" ADD CONSTRAINT "region_cells_parent_h3_check" CHECK (parent_h3 > 0);
    END IF;
END
$$;

-- A flag with a resolution time cannot still be OPEN.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'run_flags_resolved_state_check' AND conrelid = 'public.run_flags'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "run_flags" WHERE NOT (resolved_at IS NULL OR status <> 'OPEN') OR (resolved_at IS NULL OR status <> 'OPEN') IS NULL) THEN
        RAISE NOTICE 'Skipped run_flags_resolved_state_check: existing rows in run_flags violate it';
    ELSE
        ALTER TABLE "run_flags" ADD CONSTRAINT "run_flags_resolved_state_check" CHECK (resolved_at IS NULL OR status <> 'OPEN');
    END IF;
END
$$;

-- Known push platforms only.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'devices_platform_check' AND conrelid = 'public.devices'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "devices" WHERE NOT (platform IN ('ANDROID', 'IOS')) OR (platform IN ('ANDROID', 'IOS')) IS NULL) THEN
        RAISE NOTICE 'Skipped devices_platform_check: existing rows in devices violate it';
    ELSE
        ALTER TABLE "devices" ADD CONSTRAINT "devices_platform_check" CHECK (platform IN ('ANDROID', 'IOS'));
    END IF;
END
$$;

-- Token is never empty.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'devices_fcm_token_check' AND conrelid = 'public.devices'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "devices" WHERE NOT (char_length(fcm_token) >= 1) OR (char_length(fcm_token) >= 1) IS NULL) THEN
        RAISE NOTICE 'Skipped devices_fcm_token_check: existing rows in devices violate it';
    ELSE
        ALTER TABLE "devices" ADD CONSTRAINT "devices_fcm_token_check" CHECK (char_length(fcm_token) >= 1);
    END IF;
END
$$;

-- Title is never blank.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_title_check' AND conrelid = 'public.notifications'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "notifications" WHERE NOT (char_length(btrim(title)) >= 1) OR (char_length(btrim(title)) >= 1) IS NULL) THEN
        RAISE NOTICE 'Skipped notifications_title_check: existing rows in notifications violate it';
    ELSE
        ALTER TABLE "notifications" ADD CONSTRAINT "notifications_title_check" CHECK (char_length(btrim(title)) >= 1);
    END IF;
END
$$;

-- Team name is non-blank, max 50.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teams_name_check' AND conrelid = 'public.teams'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "teams" WHERE NOT (char_length(btrim(name)) BETWEEN 1 AND 50) OR (char_length(btrim(name)) BETWEEN 1 AND 50) IS NULL) THEN
        RAISE NOTICE 'Skipped teams_name_check: existing rows in teams violate it';
    ELSE
        ALTER TABLE "teams" ADD CONSTRAINT "teams_name_check" CHECK (char_length(btrim(name)) BETWEEN 1 AND 50);
    END IF;
END
$$;

-- Colour is #RRGGBB upper-case (the API upper-cases it).
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teams_color_hex_check' AND conrelid = 'public.teams'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "teams" WHERE NOT (color_hex ~ '^#[0-9A-F]{6}$') OR (color_hex ~ '^#[0-9A-F]{6}$') IS NULL) THEN
        RAISE NOTICE 'Skipped teams_color_hex_check: existing rows in teams violate it';
    ELSE
        ALTER TABLE "teams" ADD CONSTRAINT "teams_color_hex_check" CHECK (color_hex ~ '^#[0-9A-F]{6}$');
    END IF;
END
$$;

-- Invite code alphabet and length as enforced by the API.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teams_invite_code_check' AND conrelid = 'public.teams'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "teams" WHERE NOT (invite_code ~ '^[A-Z2-9]{6,12}$') OR (invite_code ~ '^[A-Z2-9]{6,12}$') IS NULL) THEN
        RAISE NOTICE 'Skipped teams_invite_code_check: existing rows in teams violate it';
    ELSE
        ALTER TABLE "teams" ADD CONSTRAINT "teams_invite_code_check" CHECK (invite_code ~ '^[A-Z2-9]{6,12}$');
    END IF;
END
$$;

-- Android versionCode is positive.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'app_releases_version_code_check' AND conrelid = 'public.app_releases'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "app_releases" WHERE NOT (version_code > 0) OR (version_code > 0) IS NULL) THEN
        RAISE NOTICE 'Skipped app_releases_version_code_check: existing rows in app_releases violate it';
    ELSE
        ALTER TABLE "app_releases" ADD CONSTRAINT "app_releases_version_code_check" CHECK (version_code > 0);
    END IF;
END
$$;

-- Version name is never blank.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'app_releases_version_name_check' AND conrelid = 'public.app_releases'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "app_releases" WHERE NOT (char_length(btrim(version_name)) >= 1) OR (char_length(btrim(version_name)) >= 1) IS NULL) THEN
        RAISE NOTICE 'Skipped app_releases_version_name_check: existing rows in app_releases violate it';
    ELSE
        ALTER TABLE "app_releases" ADD CONSTRAINT "app_releases_version_name_check" CHECK (char_length(btrim(version_name)) >= 1);
    END IF;
END
$$;

-- SHA-256 is 64 lower-case hex characters.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'app_releases_sha256_check' AND conrelid = 'public.app_releases'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "app_releases" WHERE NOT (sha256 ~ '^[0-9a-f]{64}$') OR (sha256 ~ '^[0-9a-f]{64}$') IS NULL) THEN
        RAISE NOTICE 'Skipped app_releases_sha256_check: existing rows in app_releases violate it';
    ELSE
        ALTER TABLE "app_releases" ADD CONSTRAINT "app_releases_sha256_check" CHECK (sha256 ~ '^[0-9a-f]{64}$');
    END IF;
END
$$;

-- APK location is never blank.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'app_releases_apk_url_check' AND conrelid = 'public.app_releases'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "app_releases" WHERE NOT (char_length(btrim(apk_url)) >= 1) OR (char_length(btrim(apk_url)) >= 1) IS NULL) THEN
        RAISE NOTICE 'Skipped app_releases_apk_url_check: existing rows in app_releases violate it';
    ELSE
        ALTER TABLE "app_releases" ADD CONSTRAINT "app_releases_apk_url_check" CHECK (char_length(btrim(apk_url)) >= 1);
    END IF;
END
$$;

-- Cannot complete before joining.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'challenge_participants_completion_check' AND conrelid = 'public.challenge_participants'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "challenge_participants" WHERE NOT (completed_at IS NULL OR completed_at >= joined_at) OR (completed_at IS NULL OR completed_at >= joined_at) IS NULL) THEN
        RAISE NOTICE 'Skipped challenge_participants_completion_check: existing rows in challenge_participants violate it';
    ELSE
        ALTER TABLE "challenge_participants" ADD CONSTRAINT "challenge_participants_completion_check" CHECK (completed_at IS NULL OR completed_at >= joined_at);
    END IF;
END
$$;

-- Gear name is non-blank, max 60.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'gear_name_check' AND conrelid = 'public.gear'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "gear" WHERE NOT (char_length(btrim(name)) BETWEEN 1 AND 60) OR (char_length(btrim(name)) BETWEEN 1 AND 60) IS NULL) THEN
        RAISE NOTICE 'Skipped gear_name_check: existing rows in gear violate it';
    ELSE
        ALTER TABLE "gear" ADD CONSTRAINT "gear_name_check" CHECK (char_length(btrim(name)) BETWEEN 1 AND 60);
    END IF;
END
$$;

-- Region name is never blank.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'regions_name_check' AND conrelid = 'public.regions'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "regions" WHERE NOT (char_length(btrim(name)) >= 1) OR (char_length(btrim(name)) >= 1) IS NULL) THEN
        RAISE NOTICE 'Skipped regions_name_check: existing rows in regions violate it';
    ELSE
        ALTER TABLE "regions" ADD CONSTRAINT "regions_name_check" CHECK (char_length(btrim(name)) >= 1);
    END IF;
END
$$;

-- Zone name is never blank.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'restricted_zones_name_check' AND conrelid = 'public.restricted_zones'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "restricted_zones" WHERE NOT (char_length(btrim(name)) >= 1) OR (char_length(btrim(name)) >= 1) IS NULL) THEN
        RAISE NOTICE 'Skipped restricted_zones_name_check: existing rows in restricted_zones violate it';
    ELSE
        ALTER TABLE "restricted_zones" ADD CONSTRAINT "restricted_zones_name_check" CHECK (char_length(btrim(name)) >= 1);
    END IF;
END
$$;

-- Audit action name is never blank.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_actions_action_check' AND conrelid = 'public.admin_actions'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "admin_actions" WHERE NOT (char_length(btrim(action)) >= 1) OR (char_length(btrim(action)) >= 1) IS NULL) THEN
        RAISE NOTICE 'Skipped admin_actions_action_check: existing rows in admin_actions violate it';
    ELSE
        ALTER TABLE "admin_actions" ADD CONSTRAINT "admin_actions_action_check" CHECK (char_length(btrim(action)) >= 1);
    END IF;
END
$$;

-- Setting key is never blank.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'game_settings_key_check' AND conrelid = 'public.game_settings'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "game_settings" WHERE NOT (char_length(btrim(key)) >= 1) OR (char_length(btrim(key)) >= 1) IS NULL) THEN
        RAISE NOTICE 'Skipped game_settings_key_check: existing rows in game_settings violate it';
    ELSE
        ALTER TABLE "game_settings" ADD CONSTRAINT "game_settings_key_check" CHECK (char_length(btrim(key)) >= 1);
    END IF;
END
$$;

-- IP address text is never empty.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'login_attempts_ip_check' AND conrelid = 'public.login_attempts'::regclass) THEN
        NULL;
    ELSIF EXISTS (SELECT 1 FROM "login_attempts" WHERE NOT (char_length(ip_address) >= 1) OR (char_length(ip_address) >= 1) IS NULL) THEN
        RAISE NOTICE 'Skipped login_attempts_ip_check: existing rows in login_attempts violate it';
    ELSE
        ALTER TABLE "login_attempts" ADD CONSTRAINT "login_attempts_ip_check" CHECK (char_length(ip_address) >= 1);
    END IF;
END
$$;

-- Indexes for the 12 foreign-key columns that had no covering index (docs/DATABASE.md).
-- Additive only; IF NOT EXISTS makes it safe to re-run. Plain btree (no CONCURRENTLY) because
-- Prisma runs each migration in a transaction; the tables are small enough that the brief lock is fine.

CREATE INDEX IF NOT EXISTS "hex_ownership_run_id_idx"        ON "hex_ownership" ("run_id");
CREATE INDEX IF NOT EXISTS "run_flags_run_id_idx"            ON "run_flags" ("run_id");
CREATE INDEX IF NOT EXISTS "run_flags_reporter_id_idx"       ON "run_flags" ("reporter_id");
CREATE INDEX IF NOT EXISTS "run_flags_resolver_id_idx"       ON "run_flags" ("resolver_id");
CREATE INDEX IF NOT EXISTS "run_flags_zone_id_idx"           ON "run_flags" ("zone_id");
CREATE INDEX IF NOT EXISTS "run_comments_user_id_idx"        ON "run_comments" ("user_id");
CREATE INDEX IF NOT EXISTS "season_scores_user_id_idx"       ON "season_scores" ("user_id");
CREATE INDEX IF NOT EXISTS "user_badges_badge_id_idx"        ON "user_badges" ("badge_id");
CREATE INDEX IF NOT EXISTS "user_blocks_blocked_id_idx"      ON "user_blocks" ("blocked_id");
CREATE INDEX IF NOT EXISTS "content_reports_reporter_id_idx" ON "content_reports" ("reporter_id");
CREATE INDEX IF NOT EXISTS "challenges_created_by_idx"       ON "challenges" ("created_by");
CREATE INDEX IF NOT EXISTS "auth_tokens_replaced_by_id_idx"  ON "auth_tokens" ("replaced_by_id");

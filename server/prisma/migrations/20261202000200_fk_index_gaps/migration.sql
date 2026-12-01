-- Two foreign keys were only "covered" by PARTIAL unique indexes, which cannot serve a general lookup:
--   team_members.team_id  -> team_members_one_captain_per_team_idx is WHERE role = 'CAPTAIN' (roster and team delete scan the rest)
--   data_exports.user_id  -> data_exports_one_active_per_user is WHERE status IN ('PENDING','READY') (FAILED rows are unindexed)
-- Additive plain btree indexes; IF NOT EXISTS makes the migration re-runnable.

CREATE INDEX IF NOT EXISTS "team_members_team_id_idx" ON "team_members" ("team_id");
CREATE INDEX IF NOT EXISTS "data_exports_user_id_idx" ON "data_exports" ("user_id");

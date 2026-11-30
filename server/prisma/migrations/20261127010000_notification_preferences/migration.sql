-- Migration B (owner-approved 2026-11-27, docs/SCHEMA_PROPOSAL_SOCIAL.md): notification preferences.
-- Additive only. One optional row per user; a missing row means "all defaults". Push tokens use the existing devices table.
CREATE TABLE "notification_preferences" (
    "user_id" UUID NOT NULL,
    "push_enabled" BOOLEAN NOT NULL DEFAULT true,
    "hex_lost" BOOLEAN NOT NULL DEFAULT true,
    "kudos" BOOLEAN NOT NULL DEFAULT true,
    "comment" BOOLEAN NOT NULL DEFAULT true,
    "follower" BOOLEAN NOT NULL DEFAULT true,
    "team" BOOLEAN NOT NULL DEFAULT true,
    "challenge" BOOLEAN NOT NULL DEFAULT true,
    "goal" BOOLEAN NOT NULL DEFAULT true,
    "season" BOOLEAN NOT NULL DEFAULT true,
    "quiet_start_min" SMALLINT,
    "quiet_end_min" SMALLINT,
    "utc_offset_min" SMALLINT NOT NULL DEFAULT 330,
    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "notification_preferences_quiet_range_check" CHECK (
        ("quiet_start_min" IS NULL AND "quiet_end_min" IS NULL)
        OR ("quiet_start_min" IS NOT NULL AND "quiet_end_min" IS NOT NULL AND "quiet_start_min" BETWEEN 0 AND 1439 AND "quiet_end_min" BETWEEN 0 AND 1439 AND "quiet_start_min" <> "quiet_end_min")),
    CONSTRAINT "notification_preferences_utc_offset_check" CHECK ("utc_offset_min" BETWEEN -840 AND 840)
);

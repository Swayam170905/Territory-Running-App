-- Migration C (challenges part) (owner-approved 2026-11-27, docs/SCHEMA_PROPOSAL_SOCIAL.md).
-- Additive only. Reuses the GoalMetric enum from the goals migration; no new enum values.
-- Challenges are created only by the owner (server/scripts/create-challenge.js), never through the public API.

CREATE TABLE "challenges" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "title" VARCHAR(80) NOT NULL,
    "description" VARCHAR(500),
    "metric" "GoalMetric" NOT NULL,
    "target_value" INTEGER NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "team_id" UUID,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "challenges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "challenges_title_check" CHECK (char_length(btrim("title")) BETWEEN 1 AND 80),
    CONSTRAINT "challenges_description_check" CHECK ("description" IS NULL OR char_length("description") <= 500),
    CONSTRAINT "challenges_target_value_check" CHECK ("target_value" > 0),
    CONSTRAINT "challenges_window_check" CHECK ("ends_at" > "starts_at"),
    CONSTRAINT "challenges_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "challenges_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
);

CREATE INDEX "challenges_ends_at_idx" ON "challenges" ("ends_at");
CREATE INDEX "challenges_team_id_idx" ON "challenges" ("team_id");

CREATE TABLE "challenge_participants" (
    "challenge_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),
    CONSTRAINT "challenge_participants_pkey" PRIMARY KEY ("challenge_id", "user_id"),
    CONSTRAINT "challenge_participants_challenge_id_fkey" FOREIGN KEY ("challenge_id") REFERENCES "challenges"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "challenge_participants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE INDEX "challenge_participants_user_id_idx" ON "challenge_participants" ("user_id");

-- Migration A (owner-approved 2026-11-27, docs/SCHEMA_PROPOSAL_SOCIAL.md): social basics.
-- Additive only. New enum TYPES are created here (no ALTER TYPE ... ADD VALUE), so the
-- new values can be used in the same transaction. runs.gear_id is deliberately NOT added
-- here (migration C).

CREATE TYPE "FollowStatus" AS ENUM ('ACCEPTED', 'PENDING');
CREATE TYPE "ReportTarget" AS ENUM ('RUN', 'COMMENT', 'USER');
CREATE TYPE "ReportReason" AS ENUM ('SPAM', 'HARASSMENT', 'INAPPROPRIATE', 'CHEATING', 'OTHER');
CREATE TYPE "ReportStatus" AS ENUM ('OPEN', 'REVIEWED', 'DISMISSED');

-- Existing follows stay ACCEPTED through the default; no row is rewritten semantically.
ALTER TABLE "follows" ADD COLUMN "status" "FollowStatus" NOT NULL DEFAULT 'ACCEPTED';

ALTER TABLE "runs"
    ADD COLUMN "title" VARCHAR(80),
    ADD COLUMN "description" TEXT,
    ADD COLUMN "perceived_effort" SMALLINT,
    ADD COLUMN "hidden_from_feed" BOOLEAN NOT NULL DEFAULT false,
    ADD CONSTRAINT "runs_perceived_effort_check" CHECK ("perceived_effort" IS NULL OR "perceived_effort" BETWEEN 1 AND 10),
    ADD CONSTRAINT "runs_title_length_check" CHECK ("title" IS NULL OR char_length(btrim("title", E' \t\r\n')) BETWEEN 1 AND 80),
    ADD CONSTRAINT "runs_description_length_check" CHECK ("description" IS NULL OR char_length("description") <= 500);

CREATE TABLE "run_kudos" (
    "run_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "run_kudos_pkey" PRIMARY KEY ("run_id", "user_id"),
    CONSTRAINT "run_kudos_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "runs"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "run_kudos_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE TABLE "run_comments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "run_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "body" VARCHAR(500) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(6),
    CONSTRAINT "run_comments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "run_comments_body_length_check" CHECK (char_length(btrim("body", E' \t\r\n')) BETWEEN 1 AND 500),
    CONSTRAINT "run_comments_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "runs"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "run_comments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE TABLE "user_blocks" (
    "blocker_id" UUID NOT NULL,
    "blocked_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_blocks_pkey" PRIMARY KEY ("blocker_id", "blocked_id"),
    CONSTRAINT "user_blocks_no_self_block_check" CHECK ("blocker_id" <> "blocked_id"),
    CONSTRAINT "user_blocks_blocker_id_fkey" FOREIGN KEY ("blocker_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT "user_blocks_blocked_id_fkey" FOREIGN KEY ("blocked_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

-- target_id is polymorphic (run, comment or user) and deliberately has no foreign key,
-- so a report survives for the owner after the content is removed. Deletion of the
-- reporter keeps the row but anonymises it (SET NULL); the service also clears the note.
CREATE TABLE "content_reports" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "reporter_id" UUID,
    "target_type" "ReportTarget" NOT NULL,
    "target_id" UUID NOT NULL,
    "reason" "ReportReason" NOT NULL,
    "note" VARCHAR(300),
    "status" "ReportStatus" NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "content_reports_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "content_reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
);

CREATE INDEX "run_kudos_user_id_created_at_idx" ON "run_kudos"("user_id", "created_at");
CREATE INDEX "run_comments_run_id_created_at_id_idx" ON "run_comments"("run_id", "created_at", "id");
CREATE INDEX "follows_followee_id_idx" ON "follows"("followee_id");
-- Hand-written (Prisma cannot express these two):
CREATE INDEX "runs_valid_started_at_idx" ON "runs"("started_at") WHERE "status" = 'VALID' AND "deleted_at" IS NULL;
CREATE INDEX "users_display_name_lower_idx" ON "users"(lower("display_name") text_pattern_ops);

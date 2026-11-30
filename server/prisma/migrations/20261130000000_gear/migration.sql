-- Migration C (gear part) (owner-approved 2026-11-27, docs/SCHEMA_PROPOSAL_SOCIAL.md).
-- Additive only. gear table + runs.gear_id (FK ON DELETE SET NULL).

CREATE TYPE "GearKind" AS ENUM ('SHOES');

CREATE TABLE "gear" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "brand" VARCHAR(40),
    "kind" "GearKind" NOT NULL DEFAULT 'SHOES',
    "start_distance_m" INTEGER NOT NULL DEFAULT 0 CHECK ("start_distance_m" >= 0),
    "retire_at_m" INTEGER CHECK ("retire_at_m" IS NULL OR "retire_at_m" > 0),
    "retired_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "gear_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "gear_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE INDEX "gear_user_id_idx" ON "gear" ("user_id");

ALTER TABLE "runs" ADD COLUMN "gear_id" UUID;
ALTER TABLE "runs" ADD CONSTRAINT "runs_gear_id_fkey" FOREIGN KEY ("gear_id") REFERENCES "gear"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
CREATE INDEX "runs_gear_id_idx" ON "runs" ("gear_id");
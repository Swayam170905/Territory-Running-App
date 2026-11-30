-- Migration C (goals part) (owner-approved 2026-11-27, docs/SCHEMA_PROPOSAL_SOCIAL.md).
-- Additive only. Only the goals table; challenges and gear are deferred.

CREATE TYPE "GoalMetric" AS ENUM ('DISTANCE', 'RUNS', 'HEXES');
CREATE TYPE "GoalPeriod" AS ENUM ('WEEK', 'MONTH', 'YEAR');

CREATE TABLE "goals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "metric" "GoalMetric" NOT NULL,
    "period" "GoalPeriod" NOT NULL,
    "target_value" INTEGER NOT NULL CHECK ("target_value" > 0),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archived_at" TIMESTAMPTZ(6),
    CONSTRAINT "goals_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "goals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);

-- One active goal per (user, metric, period).
CREATE UNIQUE INDEX "goals_one_active_per_metric_period"
    ON "goals" ("user_id", "metric", "period")
    WHERE "archived_at" IS NULL;

CREATE INDEX "goals_user_id_idx" ON "goals" ("user_id");
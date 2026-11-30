-- Migration B (owner-approved 2026-11-27): one new NotificationType value per step, no transaction wrapper.
-- The value is first used by a later migration or by application code.
ALTER TYPE "NotificationType" ADD VALUE 'FOLLOW_REQUEST';

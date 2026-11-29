-- Migration 0004: index for the opportunistic clean-up of expired library rows (TG_004 review): e-mail codes and OAuth states past
-- `expiresAt` are deleted, at most 100 per sweep, by the rate limiter (apps/worker/src/limits.ts).
-- Rollback: DROP INDEX verification_expires; DELETE FROM d1_migrations WHERE name = '0004_auth_cleanup.sql';
CREATE INDEX verification_expires ON verification(expiresAt);

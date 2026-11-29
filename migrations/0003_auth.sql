-- Migration 0003: accounts (TG_004, decisions D41-D55): Better Auth tables, sign-in reminders, account deletion, rate-limit counters.
-- Better Auth 1.7.28 (D1 through its Kysely adapter, camelCase column names as the library expects them): `user`, `session`, `account`,
-- `verification` (the e-mail codes live here, hashed). Dates are ISO-8601 strings, booleans 0/1. The id of a `user` row is the owner id of
-- its data (owners.kind = 'user'); no foreign key joins them, so deleting an account is an explicit, resumable flow (see the triggers).
-- Changes to existing tables
--   owners.reminders_shown  bit set of the sign-in reminders already sent to a guest (1 = the 5th lesson, 2 = the 10th).
--   owners.deleting_at      set when the owner asked to delete the account; it is the ONLY thing that lifts the append-only guards below.
--   key_lessons_no_delete / xp_events_no_delete  now let a row go only while its owner is being deleted. Everything else stays append-only:
--                           key_lessons_frozen, key_lessons_identity, xp_events_no_update, xp_events_guard are unchanged.
-- New table rate_limits: fixed-window counters of the anti-abuse limits; the key is a SHA-256 of the scope and the e-mail or IP (the raw
-- value is never stored), rows are removed when their window has passed.
-- Rollback (deletes every account and session; guests and their data are untouched; practice data of accounts stays in place):
--   DROP TABLE rate_limits; DROP TABLE verification; DROP TABLE account; DROP TABLE session; DROP TABLE "user";
--   DROP TRIGGER key_lessons_no_delete; DROP TRIGGER xp_events_no_delete;
--   CREATE TRIGGER key_lessons_no_delete BEFORE DELETE ON key_lessons WHEN OLD.status <> 'active'
--     BEGIN SELECT RAISE(ABORT, 'a finished Key Builder lesson is never deleted'); END;
--   CREATE TRIGGER xp_events_no_delete BEFORE DELETE ON xp_events BEGIN SELECT RAISE(ABORT, 'xp_events is append-only'); END;
--   ALTER TABLE owners DROP COLUMN deleting_at; ALTER TABLE owners DROP COLUMN reminders_shown;
--   DELETE FROM d1_migrations WHERE name = '0003_auth.sql';
-- Do not edit after it has been applied anywhere; add a new numbered migration instead.

CREATE TABLE "user" (
  id            TEXT PRIMARY KEY NOT NULL,
  -- the public display name (default "Typist-XXXX"), independent of the name Google or the e-mail gives
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  emailVerified INTEGER NOT NULL DEFAULT 0,
  image         TEXT,
  createdAt     TEXT NOT NULL,
  updatedAt     TEXT NOT NULL
);

CREATE TABLE session (
  id        TEXT PRIMARY KEY NOT NULL,
  expiresAt TEXT NOT NULL,
  token     TEXT NOT NULL UNIQUE,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  -- never filled (IP tracking is off); kept because the library selects the columns
  ipAddress TEXT,
  userAgent TEXT,
  userId    TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE
);
CREATE INDEX session_userId ON session(userId);

CREATE TABLE account (
  id                    TEXT PRIMARY KEY NOT NULL,
  accountId             TEXT NOT NULL,
  providerId            TEXT NOT NULL,
  userId                TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  -- Google tokens are not kept (nothing calls a Google API after sign-in); the columns stay NULL
  accessToken           TEXT,
  refreshToken          TEXT,
  idToken               TEXT,
  accessTokenExpiresAt  TEXT,
  refreshTokenExpiresAt TEXT,
  scope                 TEXT,
  password              TEXT,
  createdAt             TEXT NOT NULL,
  updatedAt             TEXT NOT NULL
);
CREATE INDEX account_userId ON account(userId);

CREATE TABLE verification (
  id         TEXT PRIMARY KEY NOT NULL,
  identifier TEXT NOT NULL,
  value      TEXT NOT NULL,
  expiresAt  TEXT NOT NULL,
  createdAt  TEXT NOT NULL,
  updatedAt  TEXT NOT NULL
);
CREATE INDEX verification_identifier ON verification(identifier);

ALTER TABLE owners ADD COLUMN reminders_shown INTEGER NOT NULL DEFAULT 0;
ALTER TABLE owners ADD COLUMN deleting_at TEXT;

DROP TRIGGER key_lessons_no_delete;
CREATE TRIGGER key_lessons_no_delete BEFORE DELETE ON key_lessons
WHEN OLD.status <> 'active' AND NOT EXISTS (SELECT 1 FROM owners o WHERE o.id = OLD.owner_id AND o.deleting_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'a finished Key Builder lesson is never deleted'); END;

DROP TRIGGER xp_events_no_delete;
CREATE TRIGGER xp_events_no_delete BEFORE DELETE ON xp_events
WHEN NOT EXISTS (SELECT 1 FROM owners o WHERE o.id = OLD.owner_id AND o.deleting_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'xp_events is append-only'); END;

CREATE TABLE rate_limits (
  key        TEXT PRIMARY KEY NOT NULL,
  window_end INTEGER NOT NULL,
  count      INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX rate_limits_window ON rate_limits(window_end);

-- Migration 0001: the first schema of TypeGuru (guest owners, typing settings, Key Builder lessons, XP ledger).
-- Every private row has an owner_id: for a guest it is the SHA-256 (hex) of the random id kept in the tg_guest cookie, later the id of
-- the account. The server resolves the owner from the session only; ids from the URL or the body are never used as the owner.
-- Raw facts are append-only: a finished lesson (completed or interrupted) never changes and is never deleted while its owner exists
-- (triggers below), the XP ledger is append-only, UNIQUE(lesson_id) stops double XP. All derived values (open keys, speed, confidence,
-- forecast, level) are computed from these rows on read, nothing derived is stored.
-- Per-letter and letter-pair facts of ONE lesson are two compact versioned JSON arrays in the lesson row (facts_version 1):
--   facts_json  = [[letter, hits, misses, meanMs], ...]        meanMs = mean time of the clean presses, 0 = none timed
--   pairs_json  = [[pair, count, totalMs, errors], ...]        pair = two letters inside a word
-- Timestamps are UTC ISO-8601 strings (YYYY-MM-DDTHH:MM:SS.sssZ), which sort like time.
-- Rollback (nothing else references these tables; it deletes all data in them):
--   DROP TABLE xp_events; DROP TABLE key_lessons; DROP TABLE owner_settings; DROP TABLE owners;
--   DELETE FROM d1_migrations WHERE name = '0001_init.sql';
-- Account deletion and guest clean-up (later tasks) must replace the key_lessons_no_delete trigger in their own migration.
-- Do not edit after it has been applied anywhere; add a new numbered migration instead.

CREATE TABLE owners (
  id           TEXT PRIMARY KEY NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('guest','user')),
  created_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE owner_settings (
  owner_id   TEXT PRIMARY KEY NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
  -- the typing settings (packages/contracts TypingSettingsSchema), validated by the server before it is written
  json       TEXT NOT NULL CHECK (json_valid(json)),
  updated_at TEXT NOT NULL
);

CREATE TABLE key_lessons (
  id             TEXT PRIMARY KEY NOT NULL,
  owner_id       TEXT NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
  status         TEXT NOT NULL CHECK (status IN ('active','completed','interrupted')),
  rules_version  TEXT NOT NULL,
  target_cpm     INTEGER NOT NULL CHECK (target_cpm BETWEEN 50 AND 1000),
  -- {"open": [...letters open when the lesson was made], "focused": letter or null}
  keys_json      TEXT NOT NULL CHECK (json_valid(keys_json)),
  -- the issued text: [{"text": "...", "kind": "word"|"pseudo"}, ...]
  text_json      TEXT NOT NULL CHECK (json_valid(text_json)),
  started_at     TEXT NOT NULL,
  ended_at       TEXT,
  active_ms      INTEGER NOT NULL DEFAULT 0 CHECK (active_ms >= 0),
  chars_typed    INTEGER NOT NULL DEFAULT 0 CHECK (chars_typed >= 0),
  errors         INTEGER NOT NULL DEFAULT 0 CHECK (errors >= 0),
  best_char_streak INTEGER CHECK (best_char_streak IS NULL OR best_char_streak >= 0),
  facts_version  INTEGER NOT NULL DEFAULT 1,
  facts_json     TEXT CHECK (facts_json IS NULL OR json_valid(facts_json)),
  pairs_json     TEXT CHECK (pairs_json IS NULL OR json_valid(pairs_json)),
  CHECK ((status = 'active') = (ended_at IS NULL)),
  -- only a completed lesson has key facts
  CHECK ((status = 'completed') = (facts_json IS NOT NULL))
);
-- the history of one owner in the order the facts are numbered
CREATE INDEX key_lessons_owner_ended ON key_lessons(owner_id, status, ended_at);
-- at most one active lesson per owner
CREATE UNIQUE INDEX key_lessons_one_active ON key_lessons(owner_id) WHERE status = 'active';

CREATE TRIGGER key_lessons_no_delete BEFORE DELETE ON key_lessons
WHEN OLD.status <> 'active'
BEGIN SELECT RAISE(ABORT, 'a finished Key Builder lesson is never deleted'); END;
CREATE TRIGGER key_lessons_frozen BEFORE UPDATE ON key_lessons
WHEN OLD.status <> 'active'
BEGIN SELECT RAISE(ABORT, 'a finished Key Builder lesson never changes'); END;
CREATE TRIGGER key_lessons_identity BEFORE UPDATE ON key_lessons
WHEN NEW.id IS NOT OLD.id OR NEW.owner_id IS NOT OLD.owner_id OR NEW.rules_version IS NOT OLD.rules_version OR NEW.target_cpm IS NOT OLD.target_cpm
  OR NEW.keys_json IS NOT OLD.keys_json OR NEW.text_json IS NOT OLD.text_json OR NEW.started_at IS NOT OLD.started_at
  OR NEW.active_ms < OLD.active_ms OR NEW.chars_typed < OLD.chars_typed OR NEW.errors < OLD.errors
BEGIN SELECT RAISE(ABORT, 'key_lessons: identity is fixed and counters only grow'); END;

CREATE TABLE xp_events (
  id           TEXT PRIMARY KEY NOT NULL,
  owner_id     TEXT NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
  lesson_id    TEXT NOT NULL UNIQUE REFERENCES key_lessons(id) ON DELETE RESTRICT,
  amount       INTEGER NOT NULL CHECK (amount > 0),
  rule_version TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
-- the XP total of an owner is a sum over this index alone
CREATE INDEX xp_events_owner ON xp_events(owner_id, amount);
CREATE TRIGGER xp_events_no_update BEFORE UPDATE ON xp_events BEGIN SELECT RAISE(ABORT, 'xp_events is append-only'); END;
CREATE TRIGGER xp_events_no_delete BEFORE DELETE ON xp_events BEGIN SELECT RAISE(ABORT, 'xp_events is append-only'); END;
CREATE TRIGGER xp_events_guard BEFORE INSERT ON xp_events
WHEN NOT EXISTS (SELECT 1 FROM key_lessons l WHERE l.id = NEW.lesson_id AND l.owner_id = NEW.owner_id AND l.status = 'completed')
BEGIN SELECT RAISE(ABORT, 'XP requires a completed lesson of the same owner'); END;

-- Migration 0002: derived per-owner state and daily aggregates (TG_003, design in docs/internal/data-design.md; decisions D29-D40).
-- Raw facts (key_lessons, xp_events) are unchanged and stay the source of truth. Next to them, ONE derived and versioned row per owner
-- (owner_state) holds what the keybr reducers have folded from the finished lessons so far, and one row per owner and learner's day
-- (owner_daily) the long-range chart figures. Both can be rebuilt from the raw facts at any time (the Worker does it lazily when a row is
-- missing or its state_version / rules_version differs, in pages of 200 lessons, resumable through rebuild_cursor), so this migration
-- does not backfill: existing data is folded on first use.
--
-- Changes
--   key_lessons.local_day  the learner's calendar day of the end of the lesson (the time zone sent with `complete`; the UTC date for an
--                          interrupted lesson); NULL on older rows = the UTC date of ended_at. A raw fact of the lesson, written once.
--   owner_state            see below. State parts (state_json: open keys and per-key accumulators, rings_json: latest samples and the
--                          forecast ring, pairs_json: letter-pair totals) are separate columns so a route reads only what it needs.
--   owner_daily            one row per owner and learner's day.
--   key_lessons_owner_finished  partial index (owner_id, ended_at DESC, id DESC) WHERE status <> 'active': the latest N finished lessons
--                          in order without a sort, and the keyset pages of a rebuild. Replaces key_lessons_owner_ended.
--   xp_events_owner        dropped: the XP total lives in owner_state.xp_total; UNIQUE(lesson_id) stays for idempotency. One index write
--                          less per lesson.
-- Triggers
--   owner_state_seq        a complete whose expected seq is stale (another writer folded a lesson first) aborts its whole batch.
--   owner_state_report_guard  see below: a lesson stored during a rebuild is refused if the rebuild finished before the commit.
--   key_lessons_interrupted  an active lesson that becomes interrupted (abort, or a newer start) counts in owner_state and owner_daily
--                          in the same transaction, unless the state is being rebuilt (the rebuild folds it later).
-- Rollback (derived data only; raw facts are untouched):
--   DROP TRIGGER key_lessons_interrupted; DROP TRIGGER owner_state_seq; DROP TRIGGER owner_state_report_guard; DROP TABLE owner_daily; DROP TABLE owner_state;
--   DROP INDEX key_lessons_owner_finished;
--   CREATE INDEX key_lessons_owner_ended ON key_lessons(owner_id, status, ended_at);
--   CREATE INDEX xp_events_owner ON xp_events(owner_id, amount);
--   ALTER TABLE key_lessons DROP COLUMN local_day;
--   DELETE FROM d1_migrations WHERE name = '0002_owner_state.sql';
-- Do not edit after it has been applied anywhere; add a new numbered migration instead.

ALTER TABLE key_lessons ADD COLUMN local_day TEXT;

CREATE TABLE owner_state (
  owner_id        TEXT PRIMARY KEY NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
  -- format of the three JSON columns (packages/core STATE_FORMAT_VERSION) and the lesson rules they were folded with
  state_version   INTEGER NOT NULL,
  rules_version   TEXT NOT NULL,
  -- completed lessons folded in: optimistic concurrency, equals lessons_done
  seq             INTEGER NOT NULL CHECK (seq >= 0),
  last_lesson_id  TEXT,
  last_ended_at   TEXT,
  xp_total        INTEGER NOT NULL DEFAULT 0 CHECK (xp_total >= 0),
  lessons_done    INTEGER NOT NULL DEFAULT 0 CHECK (lessons_done >= 0),
  interrupted     INTEGER NOT NULL DEFAULT 0 CHECK (interrupted >= 0),
  active_ms_total INTEGER NOT NULL DEFAULT 0,
  chars_total     INTEGER NOT NULL DEFAULT 0,
  chars_correct_total INTEGER NOT NULL DEFAULT 0,
  errors_total    INTEGER NOT NULL DEFAULT 0,
  best_wpm        REAL,
  best_accuracy   REAL,
  best_streak     INTEGER,
  -- NULL = the state is complete; '' = being rebuilt from the first lesson; otherwise 'ended_at|id' of the last lesson folded in
  rebuild_cursor  TEXT,
  state_json      TEXT NOT NULL CHECK (json_valid(state_json)),
  rings_json      TEXT NOT NULL CHECK (json_valid(rings_json)),
  pairs_json      TEXT NOT NULL CHECK (json_valid(pairs_json)),
  -- the report of the latest completed lesson: a repeated `complete` of it returns exactly this (idempotent without re-reading history)
  last_report_lesson TEXT,
  last_report_json   TEXT CHECK (last_report_json IS NULL OR json_valid(last_report_json)),
  updated_at      TEXT NOT NULL
);

CREATE TRIGGER owner_state_seq BEFORE UPDATE OF seq ON owner_state
WHEN NEW.seq <> OLD.seq + 1 AND OLD.rebuild_cursor IS NULL AND NEW.rebuild_cursor IS NULL
BEGIN SELECT RAISE(ABORT, 'owner_state: the state changed meanwhile'); END;

-- a complete that was prepared while a rebuild was running stores only its report; if the rebuild finished before it committed, the
-- lesson would never be folded: refuse the whole batch (the Worker then retries through the normal path)
CREATE TRIGGER owner_state_report_guard BEFORE UPDATE OF last_report_json ON owner_state
WHEN OLD.rebuild_cursor IS NULL AND NEW.rebuild_cursor IS NULL AND NEW.seq = OLD.seq AND NEW.last_report_lesson IS NOT OLD.last_report_lesson
BEGIN SELECT RAISE(ABORT, 'owner_state: the rebuild finished meanwhile'); END;

CREATE TABLE owner_daily (
  owner_id        TEXT NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
  -- the learner's calendar day (YYYY-MM-DD) in the time zone sent with `complete`
  day             TEXT NOT NULL,
  lessons         INTEGER NOT NULL DEFAULT 0,
  interrupted     INTEGER NOT NULL DEFAULT 0,
  active_ms       INTEGER NOT NULL DEFAULT 0,
  -- sum of every lesson's active time rounded to seconds
  active_seconds  INTEGER NOT NULL DEFAULT 0,
  chars           INTEGER NOT NULL DEFAULT 0,
  errors          INTEGER NOT NULL DEFAULT 0,
  wpm_sum         REAL NOT NULL DEFAULT 0,
  acc_sum         REAL NOT NULL DEFAULT 0,
  acc_n           INTEGER NOT NULL DEFAULT 0,
  max_open        INTEGER NOT NULL DEFAULT 0,
  last_target_cpm INTEGER NOT NULL DEFAULT 0,
  best_streak     INTEGER,
  PRIMARY KEY (owner_id, day)
) WITHOUT ROWID;

CREATE TRIGGER key_lessons_interrupted AFTER UPDATE ON key_lessons
WHEN OLD.status = 'active' AND NEW.status = 'interrupted'
  AND EXISTS (SELECT 1 FROM owner_state s WHERE s.owner_id = NEW.owner_id AND s.rebuild_cursor IS NULL)
BEGIN
  UPDATE owner_state SET interrupted = interrupted + 1 WHERE owner_id = NEW.owner_id;
  INSERT INTO owner_daily(owner_id, day, interrupted) VALUES (NEW.owner_id, COALESCE(NEW.local_day, substr(NEW.ended_at, 1, 10)), 1)
    ON CONFLICT(owner_id, day) DO UPDATE SET interrupted = interrupted + 1;
END;

DROP INDEX key_lessons_owner_ended;
CREATE INDEX key_lessons_owner_finished ON key_lessons(owner_id, ended_at DESC, id DESC) WHERE status <> 'active';
DROP INDEX xp_events_owner;

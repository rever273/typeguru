-- Typing layouts (TG_010): the lessons, the derived state, the daily rows and the Speed / Accuracy boards are per language. Everything that
-- exists is English. XP (the ledger) and the Level board stay one per owner.

ALTER TABLE key_lessons ADD COLUMN lang TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'ru'));

-- one index serves the finished lessons of an owner, per language; moves and deletes use its owner_id prefix
DROP INDEX key_lessons_owner_finished;
CREATE INDEX key_lessons_owner_finished ON key_lessons(owner_id, lang, ended_at DESC, id DESC);

DROP TRIGGER key_lessons_interrupted;
DROP TRIGGER key_lessons_frozen;
DROP TRIGGER key_lessons_identity;

CREATE TRIGGER key_lessons_frozen BEFORE UPDATE ON key_lessons
WHEN OLD.status <> 'active' AND NOT (
  NEW.owner_id IS NOT OLD.owner_id
  AND EXISTS (SELECT 1 FROM merges m JOIN owners g ON g.id = m.guest_id
              WHERE m.guest_id = OLD.owner_id AND m.user_id = NEW.owner_id AND m.status = 'moving' AND g.merged_into = NEW.owner_id)
  AND NOT EXISTS (SELECT 1 FROM owners u WHERE u.id = NEW.owner_id AND u.deleting_at IS NOT NULL)
  AND NEW.id IS OLD.id AND NEW.status IS OLD.status AND NEW.rules_version IS OLD.rules_version AND NEW.target_cpm IS OLD.target_cpm
  AND NEW.keys_json IS OLD.keys_json AND NEW.text_json IS OLD.text_json AND NEW.started_at IS OLD.started_at AND NEW.ended_at IS OLD.ended_at
  AND NEW.active_ms IS OLD.active_ms AND NEW.chars_typed IS OLD.chars_typed AND NEW.errors IS OLD.errors AND NEW.best_char_streak IS OLD.best_char_streak
  AND NEW.facts_version IS OLD.facts_version AND NEW.facts_json IS OLD.facts_json AND NEW.pairs_json IS OLD.pairs_json AND NEW.local_day IS OLD.local_day
  AND NEW.lang IS OLD.lang
)
BEGIN SELECT RAISE(ABORT, 'a finished Key Builder lesson never changes'); END;

CREATE TRIGGER key_lessons_identity BEFORE UPDATE ON key_lessons
WHEN NEW.id IS NOT OLD.id OR NEW.rules_version IS NOT OLD.rules_version OR NEW.target_cpm IS NOT OLD.target_cpm
  OR NEW.keys_json IS NOT OLD.keys_json OR NEW.started_at IS NOT OLD.started_at OR NEW.lang IS NOT OLD.lang
  -- the issued text is dropped when the lesson finishes, and only then, and only to the empty list
  OR (NEW.text_json IS NOT OLD.text_json AND NOT (OLD.status = 'active' AND NEW.status IN ('completed', 'interrupted') AND NEW.text_json = '[]'))
  OR NEW.active_ms < OLD.active_ms OR NEW.chars_typed < OLD.chars_typed OR NEW.errors < OLD.errors
  -- the owner changes only in a merge page (the frozen trigger has already checked the merge for a finished lesson; an active one never moves)
  OR (NEW.owner_id IS NOT OLD.owner_id AND (OLD.status = 'active'
      OR NOT EXISTS (SELECT 1 FROM merges m JOIN owners g ON g.id = m.guest_id
                     WHERE m.guest_id = OLD.owner_id AND m.user_id = NEW.owner_id AND m.status = 'moving' AND g.merged_into = NEW.owner_id)))
BEGIN SELECT RAISE(ABORT, 'key_lessons: identity is fixed and counters only grow'); END;

-- ---------- the derived state and the daily rows, keyed by (owner, language) ----------

CREATE TABLE owner_state_new (
  owner_id        TEXT NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
  lang            TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'ru')),
  state_version   INTEGER NOT NULL,
  rules_version   TEXT NOT NULL,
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
  rebuild_cursor  TEXT,
  state_json      TEXT NOT NULL CHECK (json_valid(state_json)),
  rings_json      TEXT NOT NULL CHECK (json_valid(rings_json)),
  pairs_json      TEXT NOT NULL CHECK (json_valid(pairs_json)),
  last_report_lesson TEXT,
  last_report_json   TEXT CHECK (last_report_json IS NULL OR json_valid(last_report_json)),
  updated_at      TEXT NOT NULL,
  PRIMARY KEY (owner_id, lang)
);
INSERT INTO owner_state_new SELECT owner_id, 'en', state_version, rules_version, seq, last_lesson_id, last_ended_at, xp_total, lessons_done, interrupted, active_ms_total,
  chars_total, chars_correct_total, errors_total, best_wpm, best_accuracy, best_streak, rebuild_cursor, state_json, rings_json, pairs_json, last_report_lesson, last_report_json, updated_at FROM owner_state;
DROP TABLE owner_state;
ALTER TABLE owner_state_new RENAME TO owner_state;

CREATE TRIGGER owner_state_seq BEFORE UPDATE OF seq ON owner_state
WHEN NEW.seq <> OLD.seq + 1 AND OLD.rebuild_cursor IS NULL AND NEW.rebuild_cursor IS NULL
BEGIN SELECT RAISE(ABORT, 'owner_state: the state changed meanwhile'); END;
CREATE TRIGGER owner_state_report_guard BEFORE UPDATE OF last_report_json ON owner_state
WHEN OLD.rebuild_cursor IS NULL AND NEW.rebuild_cursor IS NULL AND NEW.seq = OLD.seq AND NEW.last_report_lesson IS NOT OLD.last_report_lesson
BEGIN SELECT RAISE(ABORT, 'owner_state: the rebuild finished meanwhile'); END;

CREATE TABLE owner_daily_new (
  owner_id        TEXT NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
  lang            TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'ru')),
  day             TEXT NOT NULL,
  lessons         INTEGER NOT NULL DEFAULT 0,
  interrupted     INTEGER NOT NULL DEFAULT 0,
  active_ms       INTEGER NOT NULL DEFAULT 0,
  active_seconds  INTEGER NOT NULL DEFAULT 0,
  chars           INTEGER NOT NULL DEFAULT 0,
  errors          INTEGER NOT NULL DEFAULT 0,
  wpm_sum         REAL NOT NULL DEFAULT 0,
  acc_sum         REAL NOT NULL DEFAULT 0,
  acc_n           INTEGER NOT NULL DEFAULT 0,
  max_open        INTEGER NOT NULL DEFAULT 0,
  last_target_cpm INTEGER NOT NULL DEFAULT 0,
  best_streak     INTEGER,
  PRIMARY KEY (owner_id, lang, day)
) WITHOUT ROWID;
INSERT INTO owner_daily_new SELECT owner_id, 'en', day, lessons, interrupted, active_ms, active_seconds, chars, errors, wpm_sum, acc_sum, acc_n, max_open, last_target_cpm, best_streak FROM owner_daily;
DROP TABLE owner_daily;
ALTER TABLE owner_daily_new RENAME TO owner_daily;

CREATE TRIGGER key_lessons_interrupted AFTER UPDATE ON key_lessons
WHEN OLD.status = 'active' AND NEW.status = 'interrupted'
  AND EXISTS (SELECT 1 FROM owner_state s WHERE s.owner_id = NEW.owner_id AND s.lang = NEW.lang AND s.rebuild_cursor IS NULL)
BEGIN
  UPDATE owner_state SET interrupted = interrupted + 1 WHERE owner_id = NEW.owner_id AND lang = NEW.lang;
  INSERT INTO owner_daily(owner_id, lang, day, interrupted) VALUES (NEW.owner_id, NEW.lang, COALESCE(NEW.local_day, substr(NEW.ended_at, 1, 10)), 1)
    ON CONFLICT(owner_id, lang, day) DO UPDATE SET interrupted = interrupted + 1;
END;

-- ---------- the boards: Level stays one row per account, Speed and Accuracy are one row per account and language ----------

CREATE TABLE leaderboard_lang (
  user_id        TEXT NOT NULL,
  lang           TEXT NOT NULL CHECK (lang IN ('en', 'ru')),
  seed           TEXT NOT NULL,
  -- the account's XP total, copied so a board needs no second table
  xp_total       INTEGER NOT NULL DEFAULT 0,
  speed_wpm      REAL,
  speed_acc      REAL,
  speed_open     INTEGER,
  speed_at       TEXT,
  acc_acc        REAL,
  acc_wpm        REAL,
  acc_open       INTEGER,
  acc_at         TEXT,
  hidden         INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  updated_at     TEXT NOT NULL,
  PRIMARY KEY (user_id, lang)
) WITHOUT ROWID;
INSERT INTO leaderboard_lang SELECT user_id, 'en', seed, xp_total, speed_wpm, speed_acc, speed_open, speed_at, acc_acc, acc_wpm, acc_open, acc_at, hidden, updated_at FROM leaderboard;
CREATE INDEX leaderboard_lang_speed ON leaderboard_lang(speed_wpm DESC, speed_acc DESC, seed ASC) WHERE hidden = 0 AND speed_wpm IS NOT NULL;
CREATE INDEX leaderboard_lang_accuracy ON leaderboard_lang(acc_acc DESC, acc_wpm DESC, seed ASC) WHERE hidden = 0 AND acc_acc IS NOT NULL;
CREATE TRIGGER top_epoch_leaderboard_lang_delete AFTER DELETE ON leaderboard_lang
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;

DROP INDEX leaderboard_speed;
DROP INDEX leaderboard_accuracy;
-- speed_wpm, speed_acc and speed_open stay: the Level row shows the account's best Speed window of any language
ALTER TABLE leaderboard DROP COLUMN speed_at;
ALTER TABLE leaderboard DROP COLUMN acc_acc;
ALTER TABLE leaderboard DROP COLUMN acc_wpm;
ALTER TABLE leaderboard DROP COLUMN acc_open;
ALTER TABLE leaderboard DROP COLUMN acc_at;
-- the layouts the account has finished lessons in, comma separated
ALTER TABLE leaderboard ADD COLUMN langs TEXT NOT NULL DEFAULT 'en';
UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1;

-- Widen the training ID once. The application registry validates supported IDs.
-- Copy lesson facts and the dependent XP ledger together before swapping tables.
-- Apply atomically. Roll back the Worker with a version that understands issued Spanish lessons.

DROP TRIGGER "key_lessons_no_delete";

DROP TRIGGER "key_lessons_no_merged_insert";

DROP TRIGGER "xp_events_no_update";

DROP TRIGGER "xp_events_no_delete";

DROP TRIGGER "xp_events_guard";

DROP TRIGGER "key_lessons_frozen";

DROP TRIGGER "key_lessons_identity";

DROP TRIGGER "owner_state_seq";

DROP TRIGGER "owner_state_report_guard";

DROP TRIGGER "key_lessons_interrupted";

DROP TRIGGER "top_epoch_leaderboard_lang_delete";

DROP TRIGGER "training_lesson_facts";

CREATE TABLE key_lessons_next (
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
  pairs_json     TEXT CHECK (pairs_json IS NULL OR json_valid(pairs_json)), local_day TEXT, lang TEXT NOT NULL DEFAULT 'en' CHECK (length(lang) BETWEEN 2 AND 32 AND lang NOT GLOB '*[^a-z0-9-]*'), practice_config TEXT, opened_json TEXT CHECK (opened_json IS NULL OR json_valid(opened_json)),
  CHECK ((status = 'active') = (ended_at IS NULL)),
  -- only a completed lesson has key facts
  CHECK ((status = 'completed') = (facts_json IS NOT NULL))
);

INSERT INTO key_lessons_next ("id", "owner_id", "status", "rules_version", "target_cpm", "keys_json", "text_json", "started_at", "ended_at", "active_ms", "chars_typed", "errors", "best_char_streak", "facts_version", "facts_json", "pairs_json", "local_day", "lang", "practice_config", "opened_json") SELECT "id", "owner_id", "status", "rules_version", "target_cpm", "keys_json", "text_json", "started_at", "ended_at", "active_ms", "chars_typed", "errors", "best_char_streak", "facts_version", "facts_json", "pairs_json", "local_day", "lang", "practice_config", "opened_json" FROM key_lessons;

CREATE TABLE xp_events_next (
  id           TEXT PRIMARY KEY NOT NULL,
  owner_id     TEXT NOT NULL,
  lesson_id    TEXT NOT NULL UNIQUE REFERENCES key_lessons_next(id) ON DELETE RESTRICT,
  amount       INTEGER NOT NULL CHECK (amount >= 0),
  rule_version TEXT NOT NULL,
  created_at   TEXT NOT NULL
);

INSERT INTO xp_events_next ("id", "owner_id", "lesson_id", "amount", "rule_version", "created_at") SELECT "id", "owner_id", "lesson_id", "amount", "rule_version", "created_at" FROM xp_events;

CREATE TABLE owner_state_next (
  owner_id        TEXT NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
  lang            TEXT NOT NULL DEFAULT 'en' CHECK (length(lang) BETWEEN 2 AND 32 AND lang NOT GLOB '*[^a-z0-9-]*'),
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
  updated_at      TEXT NOT NULL, legacy_open TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (owner_id, lang)
);

INSERT INTO owner_state_next ("owner_id", "lang", "state_version", "rules_version", "seq", "last_lesson_id", "last_ended_at", "xp_total", "lessons_done", "interrupted", "active_ms_total", "chars_total", "chars_correct_total", "errors_total", "best_wpm", "best_accuracy", "best_streak", "rebuild_cursor", "state_json", "rings_json", "pairs_json", "last_report_lesson", "last_report_json", "updated_at", "legacy_open") SELECT "owner_id", "lang", "state_version", "rules_version", "seq", "last_lesson_id", "last_ended_at", "xp_total", "lessons_done", "interrupted", "active_ms_total", "chars_total", "chars_correct_total", "errors_total", "best_wpm", "best_accuracy", "best_streak", "rebuild_cursor", "state_json", "rings_json", "pairs_json", "last_report_lesson", "last_report_json", "updated_at", "legacy_open" FROM owner_state;

CREATE TABLE owner_daily_next (
  owner_id        TEXT NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
  lang            TEXT NOT NULL DEFAULT 'en' CHECK (length(lang) BETWEEN 2 AND 32 AND lang NOT GLOB '*[^a-z0-9-]*'),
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

INSERT INTO owner_daily_next ("owner_id", "lang", "day", "lessons", "interrupted", "active_ms", "active_seconds", "chars", "errors", "wpm_sum", "acc_sum", "acc_n", "max_open", "last_target_cpm", "best_streak") SELECT "owner_id", "lang", "day", "lessons", "interrupted", "active_ms", "active_seconds", "chars", "errors", "wpm_sum", "acc_sum", "acc_n", "max_open", "last_target_cpm", "best_streak" FROM owner_daily;

CREATE TABLE leaderboard_lang_next (
  user_id        TEXT NOT NULL,
  lang           TEXT NOT NULL CHECK (length(lang) BETWEEN 2 AND 32 AND lang NOT GLOB '*[^a-z0-9-]*'),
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
  updated_at     TEXT NOT NULL, own_hidden INTEGER NOT NULL DEFAULT 0 CHECK (own_hidden IN (0, 1)),
  PRIMARY KEY (user_id, lang)
) WITHOUT ROWID;

INSERT INTO leaderboard_lang_next ("user_id", "lang", "seed", "xp_total", "speed_wpm", "speed_acc", "speed_open", "speed_at", "acc_acc", "acc_wpm", "acc_open", "acc_at", "hidden", "updated_at", "own_hidden") SELECT "user_id", "lang", "seed", "xp_total", "speed_wpm", "speed_acc", "speed_open", "speed_at", "acc_acc", "acc_wpm", "acc_open", "acc_at", "hidden", "updated_at", "own_hidden" FROM leaderboard_lang;

DROP TABLE xp_events;

DROP TABLE key_lessons;

DROP TABLE owner_state;

DROP TABLE owner_daily;

ALTER TABLE key_lessons_next RENAME TO key_lessons;

ALTER TABLE xp_events_next RENAME TO xp_events;

ALTER TABLE owner_state_next RENAME TO owner_state;

ALTER TABLE owner_daily_next RENAME TO owner_daily;

-- Recreate this table without an ALTER while it is absent. Extension triggers on other tables can reference it.
DROP TABLE leaderboard_lang;
CREATE TABLE leaderboard_lang (
  user_id        TEXT NOT NULL,
  lang           TEXT NOT NULL CHECK (length(lang) BETWEEN 2 AND 32 AND lang NOT GLOB '*[^a-z0-9-]*'),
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
  updated_at     TEXT NOT NULL, own_hidden INTEGER NOT NULL DEFAULT 0 CHECK (own_hidden IN (0, 1)),
  PRIMARY KEY (user_id, lang)
) WITHOUT ROWID;
INSERT INTO leaderboard_lang ("user_id", "lang", "seed", "xp_total", "speed_wpm", "speed_acc", "speed_open", "speed_at", "acc_acc", "acc_wpm", "acc_open", "acc_at", "hidden", "updated_at", "own_hidden") SELECT "user_id", "lang", "seed", "xp_total", "speed_wpm", "speed_acc", "speed_open", "speed_at", "acc_acc", "acc_wpm", "acc_open", "acc_at", "hidden", "updated_at", "own_hidden" FROM leaderboard_lang_next;
DROP TABLE leaderboard_lang_next;

CREATE UNIQUE INDEX key_lessons_one_active ON key_lessons(owner_id) WHERE status = 'active';

CREATE TRIGGER key_lessons_no_delete BEFORE DELETE ON key_lessons
WHEN OLD.status <> 'active' AND NOT EXISTS (SELECT 1 FROM owners o WHERE o.id = OLD.owner_id AND o.deleting_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'a finished Key Builder lesson is never deleted'); END;

CREATE TRIGGER key_lessons_no_merged_insert BEFORE INSERT ON key_lessons
WHEN EXISTS (SELECT 1 FROM owners o WHERE o.id = NEW.owner_id AND (o.merged_into IS NOT NULL OR (o.kind = 'guest' AND o.deleting_at IS NOT NULL)))
BEGIN SELECT RAISE(ABORT, 'this guest was merged into an account or is being removed'); END;

CREATE TRIGGER xp_events_no_update BEFORE UPDATE ON xp_events
WHEN NOT (
  NEW.owner_id IS NOT OLD.owner_id
  AND EXISTS (SELECT 1 FROM merges m JOIN owners g ON g.id = m.guest_id
              WHERE m.guest_id = OLD.owner_id AND m.user_id = NEW.owner_id AND m.status = 'moving' AND g.merged_into = NEW.owner_id)
  AND NOT EXISTS (SELECT 1 FROM owners u WHERE u.id = NEW.owner_id AND u.deleting_at IS NOT NULL)
  AND NEW.id IS OLD.id AND NEW.lesson_id IS OLD.lesson_id AND NEW.amount IS OLD.amount AND NEW.rule_version IS OLD.rule_version AND NEW.created_at IS OLD.created_at
)
BEGIN SELECT RAISE(ABORT, 'xp_events is append-only'); END;

CREATE TRIGGER xp_events_no_delete BEFORE DELETE ON xp_events
WHEN NOT EXISTS (SELECT 1 FROM owners o WHERE o.id = OLD.owner_id AND o.deleting_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'xp_events is append-only'); END;

CREATE TRIGGER xp_events_guard BEFORE INSERT ON xp_events
WHEN NOT EXISTS (SELECT 1 FROM key_lessons l WHERE l.id = NEW.lesson_id AND l.owner_id = NEW.owner_id AND l.status = 'completed')
BEGIN SELECT RAISE(ABORT, 'XP requires a completed lesson of the same owner'); END;

CREATE INDEX key_lessons_owner_finished ON key_lessons(owner_id, lang, ended_at DESC, id DESC);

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

CREATE TRIGGER owner_state_seq BEFORE UPDATE OF seq ON owner_state
WHEN NEW.seq <> OLD.seq + 1 AND OLD.rebuild_cursor IS NULL AND NEW.rebuild_cursor IS NULL
BEGIN SELECT RAISE(ABORT, 'owner_state: the state changed meanwhile'); END;

CREATE TRIGGER owner_state_report_guard BEFORE UPDATE OF last_report_json ON owner_state
WHEN OLD.rebuild_cursor IS NULL AND NEW.rebuild_cursor IS NULL AND NEW.seq = OLD.seq AND NEW.last_report_lesson IS NOT OLD.last_report_lesson
BEGIN SELECT RAISE(ABORT, 'owner_state: the rebuild finished meanwhile'); END;

CREATE TRIGGER key_lessons_interrupted AFTER UPDATE ON key_lessons
WHEN OLD.status = 'active' AND NEW.status = 'interrupted'
  AND EXISTS (SELECT 1 FROM owner_state s WHERE s.owner_id = NEW.owner_id AND s.lang = NEW.lang AND s.rebuild_cursor IS NULL)
BEGIN
  UPDATE owner_state SET interrupted = interrupted + 1 WHERE owner_id = NEW.owner_id AND lang = NEW.lang;
  INSERT INTO owner_daily(owner_id, lang, day, interrupted) VALUES (NEW.owner_id, NEW.lang, COALESCE(NEW.local_day, substr(NEW.ended_at, 1, 10)), 1)
    ON CONFLICT(owner_id, lang, day) DO UPDATE SET interrupted = interrupted + 1;
END;

CREATE INDEX leaderboard_lang_speed ON leaderboard_lang(speed_wpm DESC, speed_acc DESC, seed ASC) WHERE hidden = 0 AND speed_wpm IS NOT NULL;

CREATE INDEX leaderboard_lang_accuracy ON leaderboard_lang(acc_acc DESC, acc_wpm DESC, seed ASC) WHERE hidden = 0 AND acc_acc IS NOT NULL;

CREATE TRIGGER top_epoch_leaderboard_lang_delete AFTER DELETE ON leaderboard_lang
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;

CREATE TRIGGER training_lesson_facts BEFORE UPDATE ON key_lessons
WHEN NEW.practice_config IS NOT OLD.practice_config
  OR (NEW.opened_json IS NOT OLD.opened_json AND NOT (OLD.status = 'active' AND NEW.status = 'completed' AND OLD.opened_json IS NULL))
BEGIN SELECT RAISE(ABORT, 'training lesson facts are immutable'); END;

UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1;

CREATE INDEX leaderboard_layout_speed ON leaderboard_lang(lang, speed_wpm DESC, speed_acc DESC, seed) WHERE hidden = 0 AND speed_wpm IS NOT NULL;
CREATE INDEX leaderboard_layout_accuracy ON leaderboard_lang(lang, acc_acc DESC, acc_wpm DESC, seed) WHERE hidden = 0 AND acc_acc IS NOT NULL;
CREATE INDEX leaderboard_layout_test ON leaderboard_test(lang, wpm DESC, acc DESC, seed);

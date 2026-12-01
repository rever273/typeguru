-- D134: the Test mode. One row per test of an owner, kept apart from key_lessons: it never feeds XP, levels, the Key Builder state,
-- statistics, the Level, Speed and Accuracy boards or TypeWorld points. A finished test keeps its counters and letter facts; an unfinished one is replaced by the next start.
-- Rollback: DROP TABLE leaderboard_test; DROP TABLE typing_tests (only test results are lost). Drop it BEFORE or together with rolling the Worker code back: older code does
-- not know this table, and with test rows present its account deletion and guest clean-up would fail on the owners foreign key.
CREATE TABLE typing_tests (
  id               TEXT PRIMARY KEY NOT NULL,
  owner_id         TEXT NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
  lang             TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('active', 'completed')),
  started_at       TEXT NOT NULL,
  ended_at         TEXT,
  text_json        TEXT NOT NULL,
  active_ms        INTEGER,
  chars_typed      INTEGER,
  errors           INTEGER,
  best_char_streak INTEGER,
  cpm              INTEGER,
  wpm              REAL,
  accuracy         REAL,
  keys_json        TEXT,
  -- 0 = the anomaly guard of the Top boards (D72) refused it: kept as the person's result, never on the Test board
  plausible        INTEGER NOT NULL DEFAULT 1 CHECK (plausible IN (0, 1))
) WITHOUT ROWID;
CREATE INDEX typing_tests_owner ON typing_tests(owner_id, status, ended_at);

-- The Test board of Top: an account's best single test per layout with at least TEST_TOP_MIN_ACCURACY (projected from typing_tests by the
-- Worker after each test and after a guest merge; deleted with the account). Rollback: DROP TABLE leaderboard_test (with the table above).
CREATE TABLE leaderboard_test (
  user_id    TEXT NOT NULL,
  lang       TEXT NOT NULL,
  seed       TEXT NOT NULL,
  wpm        REAL NOT NULL,
  acc        REAL NOT NULL,
  at         TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, lang)
) WITHOUT ROWID;
CREATE INDEX leaderboard_test_rank ON leaderboard_test(wpm DESC, acc DESC, seed ASC);
CREATE TRIGGER top_epoch_leaderboard_test_delete AFTER DELETE ON leaderboard_test
BEGIN UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1; END;

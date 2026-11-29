-- Migration 0006: the Top boards, the account's country, XP rule v2 (TG_006, decisions D67-D78).
-- Changes
--   xp_events              recreated with CHECK (amount >= 0) instead of > 0: under typing-keys-xp-v2 a lesson may pay 0 and still needs its row,
--                          because UNIQUE(lesson_id) is what makes a completion idempotent. Rows are copied as they are (v1 rows keep their
--                          rule_version and amount); the three triggers of the ledger are recreated exactly as migrations 0001, 0003 and 0005 left them.
--   leaderboard            ONE row per ACCOUNT (never a guest): the figures of the three boards, a projection of owner_state kept in step by the Worker
--                          (updated in the batch of every completed lesson, set when a rebuild finishes). It holds no name, e-mail or country: they are
--                          joined from the profile when a board is read. `seed` is the public avatar seed (HMAC of the user id), the only key a client sees.
--                          hidden = 1: the anomaly guard (D72) keeps the row off every board.
--   leaderboard_level / _speed / _accuracy   one partial index per board, in the board's own order, so each board is an index walk with a LIMIT
--                          (no sort, no temp b-tree); the ids of the partial conditions are exactly the WHERE of the queries.
--   user_profile           the public-profile settings of an account: the country of the latest sign-in (Cloudflare's request.cf.country) and whether Top
--                          may show it. Deleted with the account.
-- Rollback (derived data and profile only; the ledger keeps every row):
--   DROP TABLE user_profile; DROP TABLE leaderboard;
--   the old CHECK needs the rows with amount = 0 gone, and they must not be deleted from a ledger: keep xp_events as it is (a CHECK >= 0 is harmless)
--   and only: DELETE FROM d1_migrations WHERE name = '0006_top.sql';
--   Orphans: rows of an account that was deleted while a second Worker version (a rolling deploy, or a rollback) still wrote them are removed by
--   DELETE FROM leaderboard WHERE user_id NOT IN (SELECT id FROM "user");  DELETE FROM user_profile WHERE user_id NOT IN (SELECT id FROM "user");
--   (safe at any time; a board never shows a row without its user, the join drops it, but the rows should not stay).
-- Do not edit after it has been applied anywhere; add a new numbered migration instead.

CREATE TABLE xp_events_new (
  id           TEXT PRIMARY KEY NOT NULL,
  owner_id     TEXT NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
  lesson_id    TEXT NOT NULL UNIQUE REFERENCES key_lessons(id) ON DELETE RESTRICT,
  amount       INTEGER NOT NULL CHECK (amount >= 0),
  rule_version TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
INSERT INTO xp_events_new(id, owner_id, lesson_id, amount, rule_version, created_at) SELECT id, owner_id, lesson_id, amount, rule_version, created_at FROM xp_events;
DROP TABLE xp_events;
ALTER TABLE xp_events_new RENAME TO xp_events;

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

CREATE TABLE leaderboard (
  user_id        TEXT PRIMARY KEY NOT NULL,
  seed           TEXT NOT NULL,
  xp_total       INTEGER NOT NULL DEFAULT 0 CHECK (xp_total >= 0),
  -- when the total reached its current value (the end of the latest lesson that paid XP): the first tie-break of the Level board
  xp_reached_at  TEXT,
  speed_wpm      REAL,
  speed_acc      REAL,
  speed_open     INTEGER,
  speed_at       TEXT,
  acc_acc        REAL,
  acc_wpm        REAL,
  acc_open       INTEGER,
  acc_at         TEXT,
  hidden         INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  updated_at     TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX leaderboard_level ON leaderboard(xp_total DESC, xp_reached_at ASC, seed ASC) WHERE hidden = 0 AND xp_total > 0;
CREATE INDEX leaderboard_speed ON leaderboard(speed_wpm DESC, speed_acc DESC, seed ASC) WHERE hidden = 0 AND speed_wpm IS NOT NULL;
CREATE INDEX leaderboard_accuracy ON leaderboard(acc_acc DESC, acc_wpm DESC, seed ASC) WHERE hidden = 0 AND acc_acc IS NOT NULL;

CREATE TABLE user_profile (
  user_id      TEXT PRIMARY KEY NOT NULL,
  -- ISO 3166-1 alpha-2 of the latest sign-in; NULL = unknown
  country      TEXT CHECK (country IS NULL OR length(country) = 2),
  show_country INTEGER NOT NULL DEFAULT 1 CHECK (show_country IN (0, 1)),
  updated_at   TEXT NOT NULL
) WITHOUT ROWID;

-- D246: Top has three tabs, Practice, Test and Builders. Two projections for them; no fact changes and no trigger is added.
-- Apply BEFORE the Worker that uses it; the Worker before it does not know these tables and works on. Lessons and tests finished between the
-- migration and the deploy are not in them: run the two INSERTs below once more after the deploy (they can be repeated at any time).
-- Rollback: the Worker first, then DROP TABLE leaderboard_practice; DROP TABLE leaderboard_tests; and, because leaderboard_test is not written any
-- more, the INSERT of 0066 without its last WHERE. leaderboard_test stays for that rollback only.

-- Practice: the totals of a person over all completed lessons, one row per layout and one (lang = '') over all of them, guests included.
-- The rows go with the person's Level row (every deletion and merge removes that one already, and it moves the cache epoch).
CREATE TABLE leaderboard_practice (
  user_id   TEXT NOT NULL REFERENCES leaderboard(user_id) ON DELETE CASCADE,
  lang      TEXT NOT NULL,
  seed      TEXT NOT NULL,
  xp        INTEGER NOT NULL,
  -- when the XP total was reached: the earlier one goes first on a tie
  at        TEXT NOT NULL,
  lessons   INTEGER NOT NULL,
  active_ms INTEGER NOT NULL,
  wpm       REAL,
  acc       REAL,
  hidden    INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  PRIMARY KEY (user_id, lang)
) WITHOUT ROWID;
CREATE INDEX leaderboard_practice_xp ON leaderboard_practice(lang, xp DESC, at ASC, seed ASC) WHERE hidden = 0 AND xp > 0;
CREATE INDEX leaderboard_practice_time ON leaderboard_practice(lang, active_ms DESC, seed ASC, xp) WHERE hidden = 0 AND xp > 0;
-- a place by speed or accuracy needs 10 lessons (PRACTICE_MIN_LESSONS); the columns after the seed let a count of the people ahead stay in the index
CREATE INDEX leaderboard_practice_speed ON leaderboard_practice(lang, wpm DESC, acc DESC, seed ASC, xp, lessons, hidden) WHERE hidden = 0 AND xp > 0 AND lessons >= 10;
CREATE INDEX leaderboard_practice_accuracy ON leaderboard_practice(lang, acc DESC, wpm DESC, seed ASC, xp, lessons, hidden) WHERE hidden = 0 AND xp > 0 AND lessons >= 10;

-- Test: the best test of an account per layout, kind of text (words, books) and group (0 = small letters alone, 1 = with anything added)
-- The rows go with the owner, also when a Worker that does not know this table deletes the account.
CREATE TABLE leaderboard_tests (
  user_id   TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  lang      TEXT NOT NULL,
  kind      TEXT NOT NULL CHECK (kind IN ('words', 'books')),
  has_extra INTEGER NOT NULL CHECK (has_extra IN (0, 1)),
  seed      TEXT NOT NULL,
  wpm       REAL NOT NULL,
  acc       REAL NOT NULL,
  at        TEXT NOT NULL,
  PRIMARY KEY (user_id, lang, kind, has_extra)
) WITHOUT ROWID;
CREATE INDEX leaderboard_tests_rank ON leaderboard_tests(kind, has_extra, wpm DESC, acc DESC, seed ASC);
CREATE INDEX leaderboard_tests_layout ON leaderboard_tests(lang, kind, has_extra, wpm DESC, acc DESC, seed ASC);

INSERT INTO leaderboard_practice(user_id, lang, seed, xp, at, lessons, active_ms, wpm, acc, hidden)
SELECT l.user_id, s.lang, l.seed, s.xp_total, COALESCE(json_extract(s.state_json, '$.l.xpReachedAt'), ''), s.lessons_done, s.active_ms_total,
  CASE WHEN s.active_ms_total > 0 THEN 12000.0 * s.chars_correct_total / s.active_ms_total END,
  CASE WHEN s.chars_total > 0 THEN 100.0 * s.chars_correct_total / s.chars_total END, l.hidden
FROM owner_state s JOIN leaderboard l ON l.user_id = s.owner_id
WHERE s.lessons_done > 0 AND s.rebuild_cursor IS NULL
UNION ALL
SELECT l.user_id, '', l.seed, SUM(s.xp_total), COALESCE(l.xp_reached_at, ''), SUM(s.lessons_done), SUM(s.active_ms_total),
  CASE WHEN SUM(s.active_ms_total) > 0 THEN 12000.0 * SUM(s.chars_correct_total) / SUM(s.active_ms_total) END,
  CASE WHEN SUM(s.chars_total) > 0 THEN 100.0 * SUM(s.chars_correct_total) / SUM(s.chars_total) END, l.hidden
FROM owner_state s JOIN leaderboard l ON l.user_id = s.owner_id
WHERE s.lessons_done > 0
  AND NOT EXISTS (SELECT 1 FROM owner_state p WHERE p.owner_id = l.user_id AND p.rebuild_cursor IS NOT NULL
    AND EXISTS (SELECT 1 FROM key_lessons k WHERE k.owner_id = p.owner_id AND k.lang = p.lang AND k.status = 'completed'))
GROUP BY l.user_id
ON CONFLICT(user_id, lang) DO UPDATE SET seed = excluded.seed, xp = excluded.xp, at = excluded.at, lessons = excluded.lessons,
  active_ms = excluded.active_ms, wpm = excluded.wpm, acc = excluded.acc, hidden = excluded.hidden;

-- the public seed of an account is the one of its rows in Top (an account without any row there enters with its next test)
INSERT INTO leaderboard_tests(user_id, lang, kind, has_extra, seed, wpm, acc, at)
SELECT t.owner_id, t.lang, t.kind, t.has_extra, COALESCE(l.seed, b.seed), t.wpm, t.accuracy * 100, t.ended_at
FROM (
  SELECT owner_id, lang, kind, has_extra, wpm, accuracy, ended_at,
    ROW_NUMBER() OVER (PARTITION BY owner_id, lang, kind, has_extra ORDER BY wpm DESC, accuracy DESC, ended_at ASC) AS n
  FROM typing_tests WHERE status = 'completed' AND plausible = 1 AND accuracy * 100 >= 85
) t
JOIN owners o ON o.id = t.owner_id AND o.kind = 'user' AND o.deleting_at IS NULL
LEFT JOIN leaderboard l ON l.user_id = t.owner_id
LEFT JOIN (SELECT user_id, MIN(seed) AS seed FROM leaderboard_test GROUP BY user_id) b ON b.user_id = t.owner_id
WHERE t.n = 1 AND COALESCE(l.seed, b.seed) IS NOT NULL
ON CONFLICT(user_id, lang, kind, has_extra) DO UPDATE SET seed = excluded.seed, wpm = excluded.wpm, acc = excluded.acc, at = excluded.at;

UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1;

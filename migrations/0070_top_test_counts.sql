-- D248: the average of the Test board is weighed by the number of tests, and everybody with lessons is on the Practice board.
-- Apply BEFORE the Worker that uses it, after 0068 and 0069. Once more after the deploy, in this order: the two INSERTs of 0068, then the UPDATE and
-- the INSERTs below. Rollback: the Worker first, then ALTER TABLE leaderboard_tests DROP COLUMN tests; the added Practice rows are right and may stay.

-- how many tests of the row's kind and group count (accurate enough and plausible)
ALTER TABLE leaderboard_tests ADD COLUMN tests INTEGER NOT NULL DEFAULT 1 CHECK (tests >= 1);
UPDATE leaderboard_tests SET tests = MAX(1, (SELECT COUNT(*) FROM typing_tests t WHERE t.owner_id = leaderboard_tests.user_id AND t.lang = leaderboard_tests.lang
  AND t.has_extra = leaderboard_tests.has_extra AND t.kind = leaderboard_tests.kind AND t.status = 'completed' AND t.plausible = 1 AND t.accuracy * 100 >= 85));

-- 0068 left out whoever had a state being rebuilt, and such a state waits as long as an issued lesson is not typed: these people were missing on the
-- board. Their rows come from the lessons themselves; the rebuild that finishes writes over them.
INSERT INTO leaderboard_practice(user_id, lang, seed, xp, at, lessons, active_ms, wpm, acc, hidden)
SELECT l.user_id, k.lang, l.seed, COALESCE(SUM(x.amount), 0), MAX(k.ended_at), COUNT(*), SUM(k.active_ms),
  CASE WHEN SUM(k.active_ms) > 0 THEN 12000.0 * SUM(MAX(0, k.chars_typed - k.errors)) / SUM(k.active_ms) END,
  CASE WHEN SUM(k.chars_typed) > 0 THEN 100.0 * SUM(MAX(0, k.chars_typed - k.errors)) / SUM(k.chars_typed) END, l.hidden
FROM leaderboard l JOIN key_lessons k ON k.owner_id = l.user_id AND k.status = 'completed' LEFT JOIN xp_events x ON x.lesson_id = k.id
WHERE NOT EXISTS (SELECT 1 FROM leaderboard_practice p WHERE p.user_id = l.user_id AND p.lang = k.lang)
GROUP BY l.user_id, k.lang;
INSERT INTO leaderboard_practice(user_id, lang, seed, xp, at, lessons, active_ms, wpm, acc, hidden)
SELECT l.user_id, '', l.seed, l.xp_total, COALESCE(l.xp_reached_at, ''), COUNT(*), SUM(k.active_ms),
  CASE WHEN SUM(k.active_ms) > 0 THEN 12000.0 * SUM(MAX(0, k.chars_typed - k.errors)) / SUM(k.active_ms) END,
  CASE WHEN SUM(k.chars_typed) > 0 THEN 100.0 * SUM(MAX(0, k.chars_typed - k.errors)) / SUM(k.chars_typed) END, l.hidden
FROM leaderboard l JOIN key_lessons k ON k.owner_id = l.user_id AND k.status = 'completed'
WHERE NOT EXISTS (SELECT 1 FROM leaderboard_practice p WHERE p.user_id = l.user_id AND p.lang = '')
GROUP BY l.user_id;

UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1;

-- Level displays overall completed-lesson averages, independently of Speed/Accuracy eligibility.
-- Rebuilds in progress retain their existing projection until the rebuild finishes.
-- Bound the one-time write; a larger deployment needs a separately paged backfill.
CREATE TABLE level_averages_migration_guard (n INTEGER NOT NULL CHECK (n <= 1000));
INSERT INTO level_averages_migration_guard SELECT COUNT(*) FROM (SELECT user_id FROM leaderboard LIMIT 1001);
DROP TABLE level_averages_migration_guard;
UPDATE leaderboard AS l SET
  speed_wpm = (SELECT CASE WHEN SUM(s.active_ms_total) > 0 THEN 12000.0 * SUM(s.chars_correct_total) / SUM(s.active_ms_total) END FROM owner_state s WHERE s.owner_id = l.user_id),
  speed_acc = (SELECT CASE WHEN SUM(s.chars_total) > 0 THEN 100.0 * SUM(s.chars_correct_total) / SUM(s.chars_total) END FROM owner_state s WHERE s.owner_id = l.user_id),
  speed_open = NULL
WHERE EXISTS (SELECT 1 FROM owner_state s WHERE s.owner_id = l.user_id AND s.lessons_done > 0)
  AND NOT EXISTS (SELECT 1 FROM owner_state p WHERE p.owner_id = l.user_id AND p.rebuild_cursor IS NOT NULL
    AND EXISTS (SELECT 1 FROM key_lessons k WHERE k.owner_id = l.user_id AND k.lang = p.lang AND k.status = 'completed'));
UPDATE top_cache_epoch SET epoch = epoch + 1 WHERE id = 1;

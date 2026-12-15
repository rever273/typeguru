-- TG_013 stage 11: site-wide practice totals for the typing tower (and, later, the mailboxes). Deploy before the Worker.
-- site_stats keeps ONE row per UTC day plus a 'total' row: the characters typed and the lessons finished in Key Builder practice by everybody
-- (guests and accounts; the typing Test mode keeps its own table and is not counted, as everywhere else). The tower reads two primary-key rows;
-- nothing ever scans lesson history again.
-- Day = the UTC calendar date of the lesson's ended_at (one boundary for the whole site; the learner-local days of owner_daily are per person).
-- Exactly once: a lesson only ever moves active -> completed once (key_lessons_frozen), and that transition is what the trigger counts. A merge only
-- changes owner_id, and an account deletion removes lessons but not the site's history, so neither moves a total. Interrupted lessons count for nothing.
-- Backfill: one bounded GROUP BY over the completed lessons of today's table, in the same transaction as the trigger, so no lesson is missed or doubled.
-- Rollback: DROP TRIGGER site_stats_lesson; DROP TABLE site_stats. The tower then shows nothing.
CREATE TABLE site_stats (
  day TEXT PRIMARY KEY NOT NULL CHECK (day = 'total' OR day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  chars INTEGER NOT NULL DEFAULT 0 CHECK (chars >= 0),
  lessons INTEGER NOT NULL DEFAULT 0 CHECK (lessons >= 0)
) WITHOUT ROWID;

INSERT INTO site_stats(day, chars, lessons)
  SELECT substr(ended_at, 1, 10), SUM(chars_typed), COUNT(*) FROM key_lessons WHERE status = 'completed' AND substr(ended_at, 1, 10) GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' GROUP BY 1;
INSERT INTO site_stats(day, chars, lessons) SELECT 'total', COALESCE(SUM(chars), 0), COALESCE(SUM(lessons), 0) FROM site_stats;

CREATE TRIGGER site_stats_lesson AFTER UPDATE OF status ON key_lessons
WHEN OLD.status = 'active' AND NEW.status = 'completed' AND substr(NEW.ended_at, 1, 10) GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
BEGIN
  INSERT INTO site_stats(day, chars, lessons) VALUES (substr(NEW.ended_at, 1, 10), NEW.chars_typed, 1)
    ON CONFLICT(day) DO UPDATE SET chars = chars + excluded.chars, lessons = lessons + 1;
  INSERT INTO site_stats(day, chars, lessons) VALUES ('total', NEW.chars_typed, 1)
    ON CONFLICT(day) DO UPDATE SET chars = chars + excluded.chars, lessons = lessons + 1;
END;

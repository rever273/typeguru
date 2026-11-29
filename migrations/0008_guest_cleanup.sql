-- Migration 0008 (TG_008, D95, D96): the guest clean-up and the cost of removing an owner row.
-- 1. A guest that the clean-up is removing is marked with owners.deleting_at (the same guarded path as account deletion, migration 0003) and takes
--    no new lesson, exactly like a merged guest (0005): the insert trigger refuses it, and the Worker treats its cookie as nobody's (owner.ts).
-- 2. Deleting an owner row makes SQLite look for child rows through the foreign keys. xp_events.owner_id and key_lessons.owner_id had NO index
--    usable for that lookup (a partial index cannot be used by it), so every deleted owner row scanned both whole tables: measured on a synthetic
--    database, that is 2 x the table size in rows read PER owner (200,000 reads at 100,000 lessons), which would eat the 5 million rows read a day
--    after a few dozen guests. Fixed without any new index entry for XP: xp_events is rebuilt without the REFERENCES owners clause (its integrity is
--    kept by the lesson foreign key, which has a unique index, and by xp_events_guard: an XP row needs a completed lesson of the same owner), and
--    key_lessons_owner_finished loses its WHERE clause so the lookup can use it (+2 rows written per lesson, see docs/capacity.md).
-- No data is lost: xp_events is copied row for row; the index is rebuilt from the table.
-- Rollback (switch the clean-up job off, then run it until SELECT count(*) FROM owners WHERE kind = 'guest' AND deleting_at IS NOT NULL is 0, a guest being removed
-- could otherwise take a lesson or stay half erased):
--   DROP INDEX key_lessons_owner_finished;
--   CREATE INDEX key_lessons_owner_finished ON key_lessons(owner_id, ended_at DESC, id DESC) WHERE status <> 'active';
--   CREATE TABLE xp_events_old (id TEXT PRIMARY KEY NOT NULL, owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
--     lesson_id TEXT NOT NULL UNIQUE REFERENCES key_lessons(id) ON DELETE RESTRICT, amount INTEGER NOT NULL CHECK (amount >= 0),
--     rule_version TEXT NOT NULL, created_at TEXT NOT NULL);
--   INSERT INTO xp_events_old SELECT id, owner_id, lesson_id, amount, rule_version, created_at FROM xp_events;
--   DROP TABLE xp_events; ALTER TABLE xp_events_old RENAME TO xp_events;   -- then re-create the three xp_events triggers exactly as 0006 defines them
--   DROP TRIGGER key_lessons_no_merged_insert;
--   CREATE TRIGGER key_lessons_no_merged_insert BEFORE INSERT ON key_lessons
--   WHEN EXISTS (SELECT 1 FROM owners o WHERE o.id = NEW.owner_id AND o.merged_into IS NOT NULL)
--   BEGIN SELECT RAISE(ABORT, 'this guest was merged into an account'); END;
--   DELETE FROM d1_migrations WHERE name = '0008_guest_cleanup.sql';
-- Do not edit after it has been applied anywhere; add a new numbered migration instead.

DROP TRIGGER key_lessons_no_merged_insert;
CREATE TRIGGER key_lessons_no_merged_insert BEFORE INSERT ON key_lessons
WHEN EXISTS (SELECT 1 FROM owners o WHERE o.id = NEW.owner_id AND (o.merged_into IS NOT NULL OR (o.kind = 'guest' AND o.deleting_at IS NOT NULL)))
BEGIN SELECT RAISE(ABORT, 'this guest was merged into an account or is being removed'); END;

CREATE TABLE xp_events_new (
  id           TEXT PRIMARY KEY NOT NULL,
  owner_id     TEXT NOT NULL,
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

-- the owner lookup of a foreign key (and of "has this owner any lesson") can now use this index; the order of the history walks is unchanged
DROP INDEX key_lessons_owner_finished;
CREATE INDEX key_lessons_owner_finished ON key_lessons(owner_id, ended_at DESC, id DESC);

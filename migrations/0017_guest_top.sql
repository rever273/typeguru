-- Guest Level projections use random public identifiers; the underlying facts remain unchanged.
-- Rollback: delete guest rows from leaderboard and drop the two guest cleanup triggers.
-- Keep the one-off projection bounded. For a larger installation, prepare a paged backfill first.
CREATE TABLE guest_top_migration_guard (n INTEGER NOT NULL CHECK (n <= 1000));
INSERT INTO guest_top_migration_guard SELECT COUNT(*) FROM (
  SELECT id FROM owners WHERE kind = 'guest' AND merged_into IS NULL AND deleting_at IS NULL LIMIT 1001
);
DROP TABLE guest_top_migration_guard;

INSERT INTO leaderboard(user_id, seed, xp_total, xp_reached_at, hidden, updated_at, langs)
SELECT o.id, 'g' || lower(hex(randomblob(12))), SUM(s.xp_total), MAX(json_extract(s.state_json, '$.l.xpReachedAt')),
  COALESCE(MAX(json_extract(s.state_json, '$.l.flagged')), 0), MAX(s.updated_at), group_concat(s.lang)
FROM owners o JOIN owner_state s ON s.owner_id = o.id AND s.lessons_done > 0
WHERE o.kind = 'guest' AND o.merged_into IS NULL AND o.deleting_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM owner_state p WHERE p.owner_id = o.id AND p.rebuild_cursor IS NOT NULL
    AND EXISTS (SELECT 1 FROM key_lessons k WHERE k.owner_id = o.id AND k.lang = p.lang AND k.status = 'completed'))
GROUP BY o.id
ON CONFLICT(user_id) DO NOTHING;

CREATE TRIGGER top_guest_inactive AFTER UPDATE OF merged_into, deleting_at ON owners
WHEN NEW.kind = 'guest' AND (NEW.merged_into IS NOT NULL OR NEW.deleting_at IS NOT NULL)
BEGIN DELETE FROM leaderboard WHERE user_id = NEW.id; END;

CREATE TRIGGER top_guest_delete AFTER DELETE ON owners
WHEN OLD.kind = 'guest'
BEGIN DELETE FROM leaderboard WHERE user_id = OLD.id; END;

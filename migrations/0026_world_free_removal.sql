-- D148: one's own block removed within a minute of its build is taken back as an undo (free, the price returned). The undo window of the
-- rules trigger grows from 15 s to 75 s (60 s, plus the page's 5 s wait before it sends a removal, plus the network); the Worker keeps the
-- undo button at 15 s. Only the trigger changes: no table, no data.
-- Rollback: recreate the trigger of 0020_world.sql (15000).

DROP TRIGGER IF EXISTS world_action_check;

CREATE TRIGGER world_action_check BEFORE INSERT ON world_actions
BEGIN
  SELECT RAISE(ABORT, 'WORLD_READ_ONLY') WHERE (SELECT mode FROM world_meta WHERE id = 1) = 'read_only';
  SELECT RAISE(ABORT, 'WORLD_DESTROY_OFF') WHERE NEW.kind = 'destroy' AND (SELECT mode FROM world_meta WHERE id = 1) = 'no_destroy';
  SELECT RAISE(ABORT, 'WORLD_BLOCKED') WHERE EXISTS (SELECT 1 FROM world_blocked WHERE owner_id = NEW.owner_id);
  SELECT RAISE(ABORT, 'WORLD_RATE_LIMITED') WHERE (SELECT COUNT(*) FROM world_actions WHERE owner_id = NEW.owner_id AND created_ms > NEW.created_ms - 2000) >= 8;
  SELECT RAISE(ABORT, 'NOT_ENOUGH_POINTS') WHERE NEW.kind <> 'undo' AND COALESCE((SELECT balance FROM world_wallet WHERE owner_id = NEW.owner_id), 0) < NEW.price;
  -- build
  SELECT RAISE(ABORT, 'CELL_OCCUPIED') WHERE NEW.kind = 'build' AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y = NEW.y);
  SELECT RAISE(ABORT, 'FIRST_BLOCK_AT_CENTRE') WHERE NEW.kind = 'build' AND (SELECT land FROM world_meta WHERE id = 1) = 0 AND NOT (NEW.x = 0 AND NEW.y = 0 AND NEW.z = 0);
  SELECT RAISE(ABORT, 'NO_ADJACENT_LAND') WHERE NEW.kind = 'build' AND NEW.y = 0 AND (SELECT land FROM world_meta WHERE id = 1) > 0
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x + 1 AND z = NEW.z AND y = 0)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x - 1 AND z = NEW.z AND y = 0)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z + 1 AND y = 0)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z - 1 AND y = 0);
  SELECT RAISE(ABORT, 'NO_FOUNDATION') WHERE NEW.kind = 'build' AND NEW.y > 0 AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y = 0);
  SELECT RAISE(ABORT, 'NO_SUPPORT') WHERE NEW.kind = 'build' AND NEW.y > 1
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y = NEW.y - 1)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y = NEW.y + 1)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x + 1 AND z = NEW.z AND y = NEW.y)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x - 1 AND z = NEW.z AND y = NEW.y)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z + 1 AND y = NEW.y)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z - 1 AND y = NEW.y);
  -- destroy: exactly the block that was shown (an old id never removes a newer block in the same cell)
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'destroy' AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE id = NEW.block_id AND x = NEW.x AND y = NEW.y AND z = NEW.z AND type = NEW.type AND rot = NEW.rot AND creator_id IS NEW.block_creator);
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'destroy' AND NEW.foreign_destroy <> (NEW.block_creator IS NOT NEW.owner_id);
  SELECT RAISE(ABORT, 'FOUNDATION_IN_USE') WHERE NEW.kind = 'destroy' AND NEW.y = 0 AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y > 0);
  -- undo: only the actor's own build of the last 75 s (D148: the Worker allows 15 s for the undo button, 60 s + 15 s for a removal), still standing as it was built, refunded at the price paid
  SELECT RAISE(ABORT, 'UNDO_EXPIRED') WHERE NEW.kind = 'undo'
    AND NOT EXISTS (SELECT 1 FROM world_actions a WHERE a.id = NEW.block_id AND a.kind = 'build' AND a.owner_id = NEW.owner_id AND a.price = NEW.price AND a.created_ms >= NEW.created_ms - 75000);
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'undo' AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE id = NEW.block_id AND x = NEW.x AND y = NEW.y AND z = NEW.z AND type = NEW.type AND rot = NEW.rot AND creator_id IS NEW.owner_id);
  SELECT RAISE(ABORT, 'FOUNDATION_IN_USE') WHERE NEW.kind = 'undo' AND NEW.y = 0 AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y > 0);
  SELECT RAISE(ABORT, 'DESTROY_LIMIT') WHERE NEW.foreign_destroy = 1
    AND (SELECT COUNT(*) FROM world_actions WHERE owner_id = NEW.owner_id AND foreign_destroy = 1 AND created_ms > NEW.created_ms - 86400000) >= (SELECT foreign_destroy_limit FROM world_meta WHERE id = 1);
END;

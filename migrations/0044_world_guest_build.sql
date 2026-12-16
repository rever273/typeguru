-- Rollback: restore the account-only Worker and drop world_guest_guard and world_guest_forget.
-- To restore the old undo rule, recreate world_action_check from migration 0034.
-- Existing guest blocks and transferred ownership remain intact.
CREATE TRIGGER world_guest_guard BEFORE INSERT ON world_actions
WHEN NEW.community = 0 AND EXISTS (SELECT 1 FROM owners WHERE id = NEW.owner_id AND kind = 'guest')
BEGIN
  SELECT RAISE(ABORT, 'WORLD_OWNER_INACTIVE') WHERE EXISTS (
    SELECT 1 FROM owners WHERE id = NEW.owner_id AND (merged_into IS NOT NULL OR deleting_at IS NOT NULL)
  );
  SELECT RAISE(ABORT, 'GUEST_BUILD_LIMIT') WHERE NEW.kind = 'build'
    AND (SELECT built FROM world_wallet WHERE owner_id = NEW.owner_id) >= 15;
  SELECT RAISE(ABORT, 'GUEST_FOREIGN_DESTROY') WHERE NEW.kind = 'destroy'
    AND NEW.block_creator IS NOT NEW.owner_id;
END;

-- Guest cleanup leaves public constructions standing and retires their ownership.
-- At most 15 standing blocks belong to a guest; community blocks are anonymous.
CREATE TRIGGER world_guest_forget AFTER DELETE ON owners
WHEN OLD.kind = 'guest'
BEGIN
  UPDATE world_blocks SET creator_id = NULL WHERE creator_id = OLD.id;
END;

-- An account may undo a fresh build transferred by its completed merge.
-- The standing block's creator is still verified below, and the audit keeps the original actor.
DROP TRIGGER IF EXISTS world_action_check;
CREATE TRIGGER world_action_check BEFORE INSERT ON world_actions
WHEN NEW.community = 0
BEGIN
  SELECT RAISE(ABORT, 'ZONE_RESERVED') WHERE EXISTS (SELECT 1 FROM community_reserved WHERE x = NEW.x AND z = NEW.z)
    OR EXISTS (SELECT 1 FROM community_builds WHERE reserved_at IS NULL AND NEW.x BETWEEN x0 AND x1 AND NEW.z BETWEEN z0 AND z1);
  SELECT RAISE(ABORT, 'NOT_ADMIN') WHERE NEW.rule = 'admin' AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = NEW.owner_id AND role = 'admin');
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.rule = 'restore' AND NEW.kind <> 'destroy';
  SELECT RAISE(ABORT, 'WORLD_READ_ONLY') WHERE NEW.rule IS NOT 'admin' AND (SELECT mode FROM world_meta WHERE id = 1) = 'read_only';
  SELECT RAISE(ABORT, 'WORLD_DESTROY_OFF') WHERE NEW.rule IS NOT 'admin' AND NEW.kind = 'destroy' AND (SELECT mode FROM world_meta WHERE id = 1) = 'no_destroy';
  SELECT RAISE(ABORT, 'WORLD_BLOCKED') WHERE EXISTS (SELECT 1 FROM world_blocked WHERE owner_id = NEW.owner_id);
  SELECT RAISE(ABORT, 'WORLD_RATE_LIMITED') WHERE (SELECT COUNT(*) FROM world_actions WHERE owner_id = NEW.owner_id AND created_ms > NEW.created_ms - 2000 AND community = 0) >= 8;
  SELECT RAISE(ABORT, 'NOT_ENOUGH_POINTS') WHERE NEW.kind <> 'undo' AND NEW.rule IS NOT 'admin' AND COALESCE((SELECT balance FROM world_wallet WHERE owner_id = NEW.owner_id), 0) < NEW.price;
  SELECT RAISE(ABORT, 'ROTATION_INVALID') WHERE NEW.kind = 'build' AND NEW.slot <> 0 AND NEW.slot <> 1 + NEW.rot;
  SELECT RAISE(ABORT, 'CELL_OCCUPIED') WHERE NEW.kind = 'build' AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y = NEW.y AND (slot = 0 OR NEW.slot = 0 OR slot = NEW.slot));
  SELECT RAISE(ABORT, 'FIRST_BLOCK_AT_CENTRE') WHERE NEW.kind = 'build' AND NEW.rule IS NOT 'admin' AND (SELECT land FROM world_meta WHERE id = 1) = 0 AND NOT (NEW.x = 0 AND NEW.y = 0 AND NEW.z = 0);
  SELECT RAISE(ABORT, 'NO_ADJACENT_LAND') WHERE NEW.kind = 'build' AND NEW.rule IS NOT 'admin' AND NEW.y = 0 AND (SELECT land FROM world_meta WHERE id = 1) > 0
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
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'destroy' AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE id = NEW.block_id AND x = NEW.x AND y = NEW.y AND z = NEW.z AND type = NEW.type AND rot = NEW.rot AND creator_id IS NEW.block_creator);
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'destroy' AND NEW.foreign_destroy <> (NEW.block_creator IS NOT NEW.owner_id AND NEW.rule IS NULL);
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.rule = 'restore' AND NEW.block_creator IS NEW.owner_id;
  SELECT RAISE(ABORT, 'FOUNDATION_IN_USE') WHERE NEW.kind = 'destroy' AND NEW.y = 0 AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y > 0);
  SELECT RAISE(ABORT, 'UNDO_EXPIRED') WHERE NEW.kind = 'undo'
    AND NOT EXISTS (SELECT 1 FROM world_actions a WHERE a.id = NEW.block_id AND a.kind = 'build' AND a.community = 0
      AND (a.owner_id = NEW.owner_id OR EXISTS (
        SELECT 1 FROM merges m WHERE m.guest_id = a.owner_id AND m.user_id = NEW.owner_id AND m.status = 'done'
      )) AND a.price = NEW.price AND a.rule IS NEW.rule AND a.created_ms >= NEW.created_ms - 75000);
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'undo' AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE id = NEW.block_id AND x = NEW.x AND y = NEW.y AND z = NEW.z AND type = NEW.type AND rot = NEW.rot AND creator_id IS NEW.owner_id);
  SELECT RAISE(ABORT, 'FOUNDATION_IN_USE') WHERE NEW.kind = 'undo' AND NEW.y = 0 AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y > 0);
  SELECT RAISE(ABORT, 'DESTROY_LIMIT') WHERE NEW.foreign_destroy = 1
    AND (SELECT COUNT(*) FROM world_actions WHERE owner_id = NEW.owner_id AND foreign_destroy = 1 AND created_ms > NEW.created_ms - 86400000) >= (SELECT foreign_destroy_limit FROM world_meta WHERE id = 1);
END;

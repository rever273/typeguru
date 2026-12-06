-- D151: TypeWorld administrators and fairer removals.
-- (1) world_actions.rule: NULL for an ordinary paid change; 'admin' for a change by an administrator in admin mode (user_roles 'admin',
--     checked here too): no points move, new land may start anywhere (islands), no daily limit, the world's modes do not stop it;
--     'restore' for removing somebody else's block that was added onto one's own building (priced at the build price by the Worker,
--     not counted against the daily limit of foreign removals). The rule never changes once written.
-- (2) The daily limit of removing other people's blocks becomes 15.
-- (3) An undo returns points only for a build that cost points (an admin build is taken back with its own rule).
-- Rollback: recreate the three triggers of 0026_world_free_removal.sql / 0020_world.sql (world_action_check, world_action_apply,
-- world_actions_fixed); the column may stay (an older Worker never writes it). The old undo check ignores `rule`: an admin build of the
-- last 75 s before a rollback could be undone with a refund of points never paid, so roll back with admin mode unused for a few minutes.

ALTER TABLE world_actions ADD COLUMN rule TEXT CHECK (rule IS NULL OR rule IN ('admin', 'restore'));

UPDATE world_meta SET foreign_destroy_limit = 15 WHERE id = 1 AND foreign_destroy_limit = 30;

DROP TRIGGER IF EXISTS world_actions_fixed;
CREATE TRIGGER world_actions_fixed BEFORE UPDATE ON world_actions
WHEN NEW.id IS NOT OLD.id OR NEW.request_id IS NOT OLD.request_id OR NEW.kind IS NOT OLD.kind OR NEW.x IS NOT OLD.x OR NEW.y IS NOT OLD.y OR NEW.z IS NOT OLD.z
  OR NEW.type IS NOT OLD.type OR NEW.rot IS NOT OLD.rot OR NEW.price IS NOT OLD.price OR NEW.block_id IS NOT OLD.block_id OR NEW.foreign_destroy IS NOT OLD.foreign_destroy
  OR NEW.created_ms IS NOT OLD.created_ms OR NEW.created_at IS NOT OLD.created_at OR NEW.block_created_at IS NOT OLD.block_created_at OR NEW.rule IS NOT OLD.rule
  OR (NEW.owner_id IS NOT OLD.owner_id AND NEW.owner_id IS NOT NULL) OR (NEW.block_creator IS NOT OLD.block_creator AND NEW.block_creator IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'world_actions only forgets its people'); END;

DROP TRIGGER IF EXISTS world_action_check;
CREATE TRIGGER world_action_check BEFORE INSERT ON world_actions
BEGIN
  SELECT RAISE(ABORT, 'NOT_ADMIN') WHERE NEW.rule = 'admin' AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = NEW.owner_id AND role = 'admin');
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.rule = 'restore' AND NEW.kind <> 'destroy';
  SELECT RAISE(ABORT, 'WORLD_READ_ONLY') WHERE NEW.rule IS NOT 'admin' AND (SELECT mode FROM world_meta WHERE id = 1) = 'read_only';
  SELECT RAISE(ABORT, 'WORLD_DESTROY_OFF') WHERE NEW.rule IS NOT 'admin' AND NEW.kind = 'destroy' AND (SELECT mode FROM world_meta WHERE id = 1) = 'no_destroy';
  SELECT RAISE(ABORT, 'WORLD_BLOCKED') WHERE EXISTS (SELECT 1 FROM world_blocked WHERE owner_id = NEW.owner_id);
  SELECT RAISE(ABORT, 'WORLD_RATE_LIMITED') WHERE (SELECT COUNT(*) FROM world_actions WHERE owner_id = NEW.owner_id AND created_ms > NEW.created_ms - 2000) >= 8;
  SELECT RAISE(ABORT, 'NOT_ENOUGH_POINTS') WHERE NEW.kind <> 'undo' AND NEW.rule IS NOT 'admin' AND COALESCE((SELECT balance FROM world_wallet WHERE owner_id = NEW.owner_id), 0) < NEW.price;
  -- build
  SELECT RAISE(ABORT, 'CELL_OCCUPIED') WHERE NEW.kind = 'build' AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y = NEW.y);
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
  -- destroy: exactly the block that was shown (an old id never removes a newer block in the same cell)
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'destroy' AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE id = NEW.block_id AND x = NEW.x AND y = NEW.y AND z = NEW.z AND type = NEW.type AND rot = NEW.rot AND creator_id IS NEW.block_creator);
  -- a removal counts against the daily limit only when it is somebody else's block taken down at the full rate
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'destroy' AND NEW.foreign_destroy <> (NEW.block_creator IS NOT NEW.owner_id AND NEW.rule IS NULL);
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.rule = 'restore' AND NEW.block_creator IS NEW.owner_id;
  SELECT RAISE(ABORT, 'FOUNDATION_IN_USE') WHERE NEW.kind = 'destroy' AND NEW.y = 0 AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y > 0);
  -- undo: only the actor's own build of the last 75 s (D148), with the rule it was built with, still standing as it was built
  SELECT RAISE(ABORT, 'UNDO_EXPIRED') WHERE NEW.kind = 'undo'
    AND NOT EXISTS (SELECT 1 FROM world_actions a WHERE a.id = NEW.block_id AND a.kind = 'build' AND a.owner_id = NEW.owner_id AND a.price = NEW.price AND a.rule IS NEW.rule AND a.created_ms >= NEW.created_ms - 75000);
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'undo' AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE id = NEW.block_id AND x = NEW.x AND y = NEW.y AND z = NEW.z AND type = NEW.type AND rot = NEW.rot AND creator_id IS NEW.owner_id);
  SELECT RAISE(ABORT, 'FOUNDATION_IN_USE') WHERE NEW.kind = 'undo' AND NEW.y = 0 AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y > 0);
  SELECT RAISE(ABORT, 'DESTROY_LIMIT') WHERE NEW.foreign_destroy = 1
    AND (SELECT COUNT(*) FROM world_actions WHERE owner_id = NEW.owner_id AND foreign_destroy = 1 AND created_ms > NEW.created_ms - 86400000) >= (SELECT foreign_destroy_limit FROM world_meta WHERE id = 1);
END;

DROP TRIGGER IF EXISTS world_action_apply;
CREATE TRIGGER world_action_apply AFTER INSERT ON world_actions
BEGIN
  -- "Builders": an owner's first successful change (read before the wallet counts it)
  UPDATE world_meta SET
    revision = NEW.id,
    builders = builders + COALESCE((SELECT acted = 0 FROM world_wallet WHERE owner_id = NEW.owner_id), 0),
    land = land + (CASE WHEN NEW.y = 0 THEN (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END) ELSE 0 END),
    blocks = blocks + (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END),
    built_total = built_total + (CASE NEW.kind WHEN 'build' THEN 1 WHEN 'undo' THEN -1 ELSE 0 END),
    destroyed_total = destroyed_total + (NEW.kind = 'destroy')
  WHERE id = 1;
  -- an admin change moves no points (D151)
  UPDATE world_wallet SET
    balance = balance + (CASE WHEN NEW.rule IS 'admin' THEN 0 WHEN NEW.kind = 'undo' THEN NEW.price ELSE -NEW.price END),
    build_spent = build_spent + (CASE WHEN NEW.rule IS 'admin' THEN 0 WHEN NEW.kind = 'build' THEN NEW.price WHEN NEW.kind = 'undo' THEN -NEW.price ELSE 0 END),
    destroy_spent = destroy_spent + (CASE WHEN NEW.rule IS 'admin' THEN 0 WHEN NEW.kind = 'destroy' THEN NEW.price ELSE 0 END),
    built = built + (CASE NEW.kind WHEN 'build' THEN 1 WHEN 'undo' THEN -1 ELSE 0 END),
    destroyed = destroyed + (NEW.kind = 'destroy'),
    acted = 1,
    updated_at = NEW.created_at
  WHERE owner_id = NEW.owner_id;
  INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at)
    SELECT NEW.id, NEW.x, NEW.y, NEW.z, NEW.cx, NEW.cz, NEW.type, NEW.rot, NEW.owner_id, NEW.created_at WHERE NEW.kind = 'build';
  DELETE FROM world_blocks WHERE NEW.kind IN ('destroy', 'undo') AND id = NEW.block_id;
  INSERT INTO world_chunks(cx, cz, revision, blocks, land)
    VALUES (NEW.cx, NEW.cz, NEW.id, (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END), (CASE WHEN NEW.y = 0 THEN (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END) ELSE 0 END))
    ON CONFLICT(cx, cz) DO UPDATE SET revision = excluded.revision, blocks = blocks + excluded.blocks, land = land + excluded.land;
END;

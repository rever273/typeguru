-- D154: wall decor on two walls of one cell (the inner corner of two walls holds a piece on each wall).
-- A block takes a slot of its cell: 0 the whole cell, wall decor 1 + its turn (one per wall it hangs on). The cell index becomes
-- (x, z, y, slot); the trigger lets a build share a cell only when both are decor on different walls. The Worker names the slot of a
-- build (core slotOf); an action without one is a whole-cell block, as before.
-- Rollback: recreate the three triggers of 0028_world_admin_fair_removal.sql (world_actions_fixed, world_action_check,
-- world_action_apply) and, once no cell holds two pieces of decor (SELECT x, y, z FROM world_blocks GROUP BY x, y, z HAVING COUNT(*) > 1),
-- DROP INDEX world_blocks_cell; CREATE UNIQUE INDEX world_blocks_cell ON world_blocks(x, z, y). The columns may stay.

ALTER TABLE world_blocks ADD COLUMN slot INTEGER NOT NULL DEFAULT 0 CHECK (slot BETWEEN 0 AND 4);
ALTER TABLE world_actions ADD COLUMN slot INTEGER NOT NULL DEFAULT 0 CHECK (slot BETWEEN 0 AND 4);

-- the wall decor of the catalog (packages/core, category "decor"; a test keeps this list equal to it)
UPDATE world_blocks SET slot = 1 + rot WHERE type IN ('wall_lantern', 'wall_lantern_brass', 'planter_red', 'planter_yellow', 'ivy', 'awning_red', 'awning_green', 'awning_blue', 'air_conditioner', 'shop_sign', 'balcony_iron', 'balcony_wood', 'cornice_white', 'cornice_stone', 'drainpipe', 'drainpipe_copper', 'shutters_green', 'shutters_blue', 'painting_landscape', 'painting_sunset', 'wall_clock', 'banner_red', 'banner_blue', 'banner_green', 'string_lights', 'bookshelf');

DROP INDEX world_blocks_cell;
CREATE UNIQUE INDEX world_blocks_cell ON world_blocks(x, z, y, slot);

DROP TRIGGER IF EXISTS world_actions_fixed;
CREATE TRIGGER world_actions_fixed BEFORE UPDATE ON world_actions
WHEN NEW.id IS NOT OLD.id OR NEW.request_id IS NOT OLD.request_id OR NEW.kind IS NOT OLD.kind OR NEW.x IS NOT OLD.x OR NEW.y IS NOT OLD.y OR NEW.z IS NOT OLD.z
  OR NEW.type IS NOT OLD.type OR NEW.rot IS NOT OLD.rot OR NEW.price IS NOT OLD.price OR NEW.block_id IS NOT OLD.block_id OR NEW.foreign_destroy IS NOT OLD.foreign_destroy
  OR NEW.created_ms IS NOT OLD.created_ms OR NEW.created_at IS NOT OLD.created_at OR NEW.block_created_at IS NOT OLD.block_created_at OR NEW.rule IS NOT OLD.rule OR NEW.slot IS NOT OLD.slot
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
  -- D154: a cell is taken by any block, except that wall decor on different walls shares it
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
  INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at, slot)
    SELECT NEW.id, NEW.x, NEW.y, NEW.z, NEW.cx, NEW.cz, NEW.type, NEW.rot, NEW.owner_id, NEW.created_at, NEW.slot WHERE NEW.kind = 'build';
  DELETE FROM world_blocks WHERE NEW.kind IN ('destroy', 'undo') AND id = NEW.block_id;
  INSERT INTO world_chunks(cx, cz, revision, blocks, land)
    VALUES (NEW.cx, NEW.cz, NEW.id, (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END), (CASE WHEN NEW.y = 0 THEN (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END) ELSE 0 END))
    ON CONFLICT(cx, cz) DO UPDATE SET revision = excluded.revision, blocks = blocks + excluded.blocks, land = land + excluded.land;
END;

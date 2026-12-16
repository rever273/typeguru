-- Rollback after reverting the Worker: DROP TRIGGER world_home_celebration; DROP TRIGGER world_build_celebration_removed; DROP TABLE world_build_celebrations.
CREATE TABLE world_build_celebrations (
  id TEXT PRIMARY KEY,
  action_id INTEGER UNIQUE,
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  z INTEGER NOT NULL,
  seen_ms INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX world_build_celebrations_recent ON world_build_celebrations(seen_ms);

CREATE TRIGGER world_home_celebration AFTER UPDATE OF status ON world_homes
WHEN OLD.status <> 'completed' AND NEW.status = 'completed'
BEGIN
  DELETE FROM world_build_celebrations WHERE id IN (
    SELECT id FROM world_build_celebrations WHERE seen_ms < NEW.completed_ms - 150000 ORDER BY seen_ms LIMIT 64
  );
  INSERT INTO world_build_celebrations(id, x, y, z, seen_ms)
    VALUES (lower(hex(randomblob(16))), (NEW.core_min_x + NEW.core_max_x) / 2,
      MAX(8, COALESCE(NEW.plaque_y, 1) + 5), (NEW.core_min_z + NEW.core_max_z) / 2, NEW.completed_ms);
END;

CREATE TRIGGER world_build_celebration_removed AFTER DELETE ON world_blocks
BEGIN
  DELETE FROM world_build_celebrations WHERE action_id = OLD.id;
END;

-- Restore the fixture check ahead of generic placement checks after 0044 recreated world_action_check.
DROP TRIGGER world_home_fixtures;
CREATE TRIGGER world_home_fixtures BEFORE INSERT ON world_actions
WHEN NEW.community = 0 AND NEW.kind IN ('build', 'destroy', 'undo')
BEGIN
  SELECT RAISE(ABORT, 'HOME_FIXTURE') WHERE EXISTS (
    SELECT 1 FROM world_home_chunks c JOIN world_homes h ON h.id = c.home_id
    WHERE c.cx = NEW.cx AND c.cz = NEW.cz AND h.status = 'completed' AND h.tree_x IS NOT NULL
      AND ((NEW.x = h.tree_x AND NEW.z = h.tree_z AND (NEW.kind = 'build' OR NEW.y = 0))
        OR (NEW.rule IS NOT 'admin' AND NEW.y = h.plaque_y AND (
             (NEW.kind = 'build' AND NEW.x = h.plaque_x AND NEW.z = h.plaque_z)
          OR (NEW.kind IN ('destroy', 'undo') AND NEW.x = h.plaque_wx AND NEW.z = h.plaque_wz)))));
END;

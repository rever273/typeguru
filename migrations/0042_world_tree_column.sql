-- Keep plaque moderation unchanged. Existing blocks above trees can still be removed.
-- Rollback: drop world_home_fixtures and restore its definition from 0037.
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

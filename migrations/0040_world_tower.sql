-- TG_013 stage 11: the permanent typing tower of TypeWorld. Deploy before the Worker.
-- world_tower: at most one row. The tower is a FIXTURE, not blocks: no player builds on its footprint or on the ring around it (world_tower_guard,
-- TOWER_SITE; explicit admin mode and the monument queue are exempt as for homes). The Worker picks the site itself the first time it is asked, from the
-- world as it is at that moment (open sea well away from every block, home plot and monument zone; no coordinates are guessed here), and
-- inserts it; the insert is revalidated by the trigger below in the same transaction, so a site that was taken meanwhile is refused and nothing is cleared.
-- status 'none' = no valid site was found (retried after an hour); 'off' = switched off by the operator (display and refresh stop, nothing is re-activated).
-- Rollback / release the reservation (reviewed, own row only): UPDATE world_tower SET status = 'off' WHERE id = 1;  (guard and display stop; the row stays so
-- the Worker never re-activates it). Re-enable: UPDATE world_tower SET status = 'active' WHERE id = 1 (revalidated against the world as it is then).
-- The 12-cell margin below is TOWER.margin in packages/core (a test keeps them equal).
CREATE TABLE world_tower (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  status TEXT NOT NULL CHECK (status IN ('active', 'none', 'off')),
  x0 INTEGER, z0 INTEGER, x1 INTEGER, z1 INTEGER,
  site_version INTEGER NOT NULL DEFAULT 1,
  checked_ms INTEGER NOT NULL,
  CHECK ((x0 IS NULL) = (status = 'none')),
  CHECK (x0 IS NULL OR (x1 - x0 = 4 AND z1 - z0 = 6 AND x0 BETWEEN -99000 AND 99000 AND z0 BETWEEN -99000 AND 99000))
);

CREATE TRIGGER world_tower_site_ins BEFORE INSERT ON world_tower WHEN NEW.status = 'active'
BEGIN
  SELECT RAISE(ABORT, 'TOWER_SITE_TAKEN') WHERE
    EXISTS (SELECT 1 FROM world_blocks WHERE cx BETWEEN (NEW.x0 - 12) >> 4 AND (NEW.x1 + 12) >> 4 AND cz BETWEEN (NEW.z0 - 12) >> 4 AND (NEW.z1 + 12) >> 4
              AND x BETWEEN NEW.x0 - 12 AND NEW.x1 + 12 AND z BETWEEN NEW.z0 - 12 AND NEW.z1 + 12)
    OR EXISTS (SELECT 1 FROM world_homes h WHERE h.min_x <= NEW.x1 + 12 AND h.max_x >= NEW.x0 - 12 AND h.min_z <= NEW.z1 + 12 AND h.max_z >= NEW.z0 - 12)
    OR EXISTS (SELECT 1 FROM community_reserved WHERE x BETWEEN NEW.x0 - 12 AND NEW.x1 + 12 AND z BETWEEN NEW.z0 - 12 AND NEW.z1 + 12)
    OR EXISTS (SELECT 1 FROM community_builds WHERE x0 <= NEW.x1 + 12 AND x1 >= NEW.x0 - 12 AND z0 <= NEW.z1 + 12 AND z1 >= NEW.z0 - 12);
END;

CREATE TRIGGER world_tower_site_upd BEFORE UPDATE OF status ON world_tower WHEN NEW.status = 'active' AND OLD.status <> 'active'
BEGIN
  SELECT RAISE(ABORT, 'TOWER_SITE_TAKEN') WHERE
    EXISTS (SELECT 1 FROM world_blocks WHERE cx BETWEEN (NEW.x0 - 12) >> 4 AND (NEW.x1 + 12) >> 4 AND cz BETWEEN (NEW.z0 - 12) >> 4 AND (NEW.z1 + 12) >> 4
              AND x BETWEEN NEW.x0 - 12 AND NEW.x1 + 12 AND z BETWEEN NEW.z0 - 12 AND NEW.z1 + 12)
    OR EXISTS (SELECT 1 FROM world_homes h WHERE h.min_x <= NEW.x1 + 12 AND h.max_x >= NEW.x0 - 12 AND h.min_z <= NEW.z1 + 12 AND h.max_z >= NEW.z0 - 12)
    OR EXISTS (SELECT 1 FROM community_reserved WHERE x BETWEEN NEW.x0 - 12 AND NEW.x1 + 12 AND z BETWEEN NEW.z0 - 12 AND NEW.z1 + 12)
    OR EXISTS (SELECT 1 FROM community_builds WHERE x0 <= NEW.x1 + 12 AND x1 >= NEW.x0 - 12 AND z0 <= NEW.z1 + 12 AND z1 >= NEW.z0 - 12);
END;

CREATE TRIGGER world_tower_guard BEFORE INSERT ON world_actions
WHEN NEW.community = 0 AND NEW.rule IS NOT 'admin'
BEGIN
  SELECT RAISE(ABORT, 'TOWER_SITE') WHERE EXISTS (
    SELECT 1 FROM world_tower t WHERE t.status = 'active' AND NEW.x BETWEEN t.x0 - 1 AND t.x1 + 1 AND NEW.z BETWEEN t.z0 - 1 AND t.z1 + 1);
END;

-- a home plot may not cover the tower's footprint or its one-cell ring (its blocks would be refused by world_tower_guard for ever)
CREATE TRIGGER world_tower_home_plot BEFORE INSERT ON world_homes
WHEN EXISTS (SELECT 1 FROM world_tower t WHERE t.id = 1 AND t.status = 'active' AND t.x0 - 1 <= NEW.max_x AND t.x1 + 1 >= NEW.min_x AND t.z0 - 1 <= NEW.max_z AND t.z1 + 1 >= NEW.min_z)
BEGIN
  SELECT RAISE(ABORT, 'TOWER_SITE');
END;

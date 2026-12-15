-- TG_013 stage 6: the personal tree completes a home. Deploy before the Worker.
-- POST /api/v1/world/home/plant turns a 'building' world_homes row into 'completed' in ONE statement (the Worker's UPDATE checks the revision,
-- the unexpired plot, every required land cell and structure block, and the tree cell, against the blocks as they stand in that same
-- transaction): there is no half-completed state. It records the tree (species, cell), the name plaque's cell and its supporting wall cell.
-- The tree and the plaque are FIXTURES of the row, not world blocks: they are never refunded, undone or destroyed by players.
-- (the column height 6 below is TREE_CLEAR_HEIGHT in packages/core; a test keeps them equal)
-- world_home_fixtures refuses (HOME_FIXTURE) a build in the tree's column (the ground cell up to TREE_CLEAR_HEIGHT above it) and in the plaque
-- cell, and a destroy or undo of the tree's ground cell and of the wall cell the plaque hangs on, even for the owner; explicit admin mode
-- and the monument queue are exempt as for homes. A completed home keeps its plot, tree and plaque when its owner rebuilds around them.
-- Growth: tree_chars_hw is a monotonic high-water mark of the owner's lifetime validated practice characters, SUM(owner_state.chars_total)
-- over the owner's languages (the authoritative counter the lesson fold already keeps; no new aggregate or backfill is needed). It is
-- raised by the two small triggers below whenever owner_state changes, so a rebuild or a guest merge in progress (a partial sum) can never lower
-- a tree, and a public read needs no join. Stage thresholds live in packages/core (TREE_STAGE_CHARS).
-- Rollback: DROP TRIGGER world_home_fixtures, world_home_tree_growth_i, world_home_tree_growth_u (completed homes lose their fixture guards
-- and growth, never their plot); the columns may stay. Never run an older Worker that completes homes without the guard.

ALTER TABLE world_homes ADD COLUMN tree_request_id TEXT;
ALTER TABLE world_homes ADD COLUMN tree_chars_hw INTEGER NOT NULL DEFAULT 0;
ALTER TABLE world_homes ADD COLUMN plaque_x INTEGER;
ALTER TABLE world_homes ADD COLUMN plaque_y INTEGER;
ALTER TABLE world_homes ADD COLUMN plaque_z INTEGER;
ALTER TABLE world_homes ADD COLUMN plaque_rot INTEGER;
ALTER TABLE world_homes ADD COLUMN plaque_wx INTEGER;
ALTER TABLE world_homes ADD COLUMN plaque_wz INTEGER;

CREATE TRIGGER world_home_fixtures BEFORE INSERT ON world_actions
WHEN NEW.community = 0 AND NEW.rule IS NOT 'admin'
BEGIN
  SELECT RAISE(ABORT, 'HOME_FIXTURE') WHERE EXISTS (
    SELECT 1 FROM world_home_chunks c JOIN world_homes h ON h.id = c.home_id
    WHERE c.cx = NEW.cx AND c.cz = NEW.cz AND h.status = 'completed' AND h.tree_x IS NOT NULL
      AND ((NEW.kind = 'build' AND ((NEW.x = h.tree_x AND NEW.z = h.tree_z AND NEW.y BETWEEN 1 AND 6)
                                    OR (NEW.x = h.plaque_x AND NEW.y = h.plaque_y AND NEW.z = h.plaque_z)))
        OR (NEW.kind IN ('destroy', 'undo') AND ((NEW.x = h.tree_x AND NEW.z = h.tree_z AND NEW.y = 0)
                                                 OR (NEW.x = h.plaque_wx AND NEW.y = h.plaque_y AND NEW.z = h.plaque_wz)))));
END;

CREATE TRIGGER world_home_tree_growth_u AFTER UPDATE OF chars_total ON owner_state
BEGIN
  UPDATE world_homes SET tree_chars_hw = (SELECT COALESCE(SUM(chars_total), 0) FROM owner_state WHERE owner_id = NEW.owner_id)
  WHERE owner_id = NEW.owner_id AND tree_species IS NOT NULL
    AND tree_chars_hw < (SELECT COALESCE(SUM(chars_total), 0) FROM owner_state WHERE owner_id = NEW.owner_id);
END;

CREATE TRIGGER world_home_tree_growth_i AFTER INSERT ON owner_state
BEGIN
  UPDATE world_homes SET tree_chars_hw = (SELECT COALESCE(SUM(chars_total), 0) FROM owner_state WHERE owner_id = NEW.owner_id)
  WHERE owner_id = NEW.owner_id AND tree_species IS NOT NULL
    AND tree_chars_hw < (SELECT COALESCE(SUM(chars_total), 0) FROM owner_state WHERE owner_id = NEW.owner_id);
END;

-- The waiting island of the galleon moves from (-156, 82) to (-201, 73), farther from the coast beside it (owner's request, 2026-12-23).
-- Its 631 land blocks (ids -21630 to -21000, written by 0062) are moved as they are; the lock and the figures of the chunks follow. The number
-- of blocks in the world does not change. Nothing happens unless the galleon still waits, nothing stands on its island and the new place is
-- free water (nobody's block, lock or home plot within 3 cells). An open page shows the move after a reload: the touched chunks get the
-- world's current revision, so every kept map tile of both places is left behind. Works with the Worker before and after it (the place is read
-- from community_ideas).
-- Rollback: the same statements with the shift turned round (x + 45, z + 9).

UPDATE community_ideas SET x = -201, z = 73
WHERE id = 'galleon' AND status = 'waiting' AND x = -156 AND z = 82
  AND (SELECT COUNT(*) FROM world_blocks WHERE id BETWEEN -21630 AND -21000 AND y = 0 AND x BETWEEN -175 AND -138 AND z BETWEEN 73 AND 91) = 631
  AND NOT EXISTS (SELECT 1 FROM world_blocks b JOIN community_reserved r ON r.x = b.x AND r.z = b.z AND r.slug = 'galleon' WHERE b.y > 0)
  AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE cx IN (-14, -13, -12) AND cz IN (3, 4, 5) AND x BETWEEN -223 AND -180 AND z BETWEEN 61 AND 85)
  AND NOT EXISTS (SELECT 1 FROM community_reserved WHERE x BETWEEN -223 AND -180 AND z BETWEEN 61 AND 85)
  AND NOT EXISTS (SELECT 1 FROM community_builds WHERE reserved_at IS NULL AND x0 <= -180 AND x1 >= -223 AND z0 <= 85 AND z1 >= 61)
  AND NOT EXISTS (SELECT 1 FROM world_homes WHERE min_x <= -180 AND max_x >= -223 AND min_z <= 85 AND max_z >= 61);

-- the old chunks give the island up
UPDATE world_chunks SET
  blocks = blocks - (SELECT COUNT(*) FROM world_blocks b WHERE b.id BETWEEN -21630 AND -21000 AND b.cx = world_chunks.cx AND b.cz = world_chunks.cz),
  land = land - (SELECT COUNT(*) FROM world_blocks b WHERE b.id BETWEEN -21630 AND -21000 AND b.cx = world_chunks.cx AND b.cz = world_chunks.cz),
  revision = (SELECT revision FROM world_meta WHERE id = 1)
WHERE EXISTS (SELECT 1 FROM community_ideas WHERE id = 'galleon' AND x = -201 AND z = 73)
  AND EXISTS (SELECT 1 FROM world_blocks b WHERE b.id BETWEEN -21630 AND -21000 AND b.cx = world_chunks.cx AND b.cz = world_chunks.cz);
DELETE FROM world_chunks WHERE blocks <= 0 AND cx BETWEEN -11 AND -9 AND cz IN (4, 5)
  AND EXISTS (SELECT 1 FROM community_ideas WHERE id = 'galleon' AND x = -201 AND z = 73);

UPDATE world_blocks SET x = x - 45, z = z - 9, cx = (x - 45) >> 4, cz = (z - 9) >> 4
WHERE id BETWEEN -21630 AND -21000 AND EXISTS (SELECT 1 FROM community_ideas WHERE id = 'galleon' AND x = -201 AND z = 73);

INSERT INTO world_chunks(cx, cz, revision, blocks, land)
SELECT cx, cz, (SELECT revision FROM world_meta WHERE id = 1), COUNT(*), COUNT(*) FROM world_blocks
WHERE id BETWEEN -21630 AND -21000 AND EXISTS (SELECT 1 FROM community_ideas WHERE id = 'galleon' AND x = -201 AND z = 73)
GROUP BY cx, cz
ON CONFLICT(cx, cz) DO UPDATE SET blocks = blocks + excluded.blocks, land = land + excluded.land, revision = excluded.revision;

-- the lock moves with it
DELETE FROM community_reserved WHERE slug = 'galleon' AND EXISTS (SELECT 1 FROM community_ideas WHERE id = 'galleon' AND x = -201 AND z = 73);
INSERT INTO community_reserved(x, z, slug)
SELECT x, z, 'galleon' FROM world_blocks
WHERE id BETWEEN -21630 AND -21000 AND EXISTS (SELECT 1 FROM community_ideas WHERE id = 'galleon' AND x = -201 AND z = 73);

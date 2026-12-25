-- D259: five places in free water are kept for future wonders, next to what stands today (16 cells of open sea to the nearest land).
-- A row without a design: its whole rectangle is closed (reserved_at IS NULL; the world trigger, the Worker's shared rule and the outline in the
-- world follow from the row alone), and the campaign waits before it, because core MONUMENTS does not know the slug. The release that
-- brings a wonder gives the row its slug (UPDATE community_builds SET slug = ... WHERE slug = 'site_7') and its zone,
-- and swaps `ord` when another place is built first (the campaign takes the lowest `ord` not begun; it is UNIQUE, so go through a free number).
-- A place is written only while nothing of anybody is there: no block in it or within 3 cells, no live home plot, no other lock, no typing
-- tower. Look after the deploy which of the five are there: SELECT slug FROM community_builds WHERE slug LIKE 'site_%'.
-- No schema or trigger changes; works with the Worker before it. Rollback: DELETE FROM community_builds WHERE slug LIKE 'site_%' AND started_at IS NULL;
WITH site(slug, ord, x0, z0, x1, z1) AS (VALUES
  ('site_7', 7, 37, 204, 117, 324),
  ('site_8', 8, -161, 150, -91, 220),
  ('site_9', 9, -261, -134, -171, -44),
  ('site_10', 10, -135, -265, -15, -145),
  ('site_11', 11, 158, 66, 248, 156)
)
INSERT INTO community_builds(slug, ord, x0, z0, x1, z1)
SELECT slug, ord, x0, z0, x1, z1 FROM site s
WHERE NOT EXISTS (SELECT 1 FROM world_blocks b WHERE b.cx BETWEEN (s.x0 - 3) >> 4 AND (s.x1 + 3) >> 4 AND b.cz BETWEEN (s.z0 - 3) >> 4 AND (s.z1 + 3) >> 4
    AND b.x BETWEEN s.x0 - 3 AND s.x1 + 3 AND b.z BETWEEN s.z0 - 3 AND s.z1 + 3)
  AND NOT EXISTS (SELECT 1 FROM world_homes h WHERE h.min_x <= s.x1 AND h.max_x >= s.x0 AND h.min_z <= s.z1 AND h.max_z >= s.z0
    AND (h.expires_ms IS NULL OR h.expires_ms > CAST(strftime('%s', 'now') AS INTEGER) * 1000))
  AND NOT EXISTS (SELECT 1 FROM community_reserved r WHERE r.x BETWEEN s.x0 AND s.x1 AND r.z BETWEEN s.z0 AND s.z1)
  AND NOT EXISTS (SELECT 1 FROM community_builds c WHERE c.reserved_at IS NULL AND c.x0 <= s.x1 AND c.x1 >= s.x0 AND c.z0 <= s.z1 AND c.z1 >= s.z0)
  AND NOT EXISTS (SELECT 1 FROM world_tower t WHERE t.status = 'active' AND t.x0 - 12 <= s.x1 AND t.x1 + 12 >= s.x0 AND t.z0 - 12 <= s.z1 AND t.z1 + 12 >= s.z0);

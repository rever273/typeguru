-- 2026-12-18 (owner): the monuments are built in a new order: Babel (being built), Petra, Colossus, the Great Wall, the Colosseum.
-- The order is community_builds.ord (the queue run starts the first row not started yet); the pace and the factors are in packages/core (COMMUNITY, MONUMENTS).
-- Blocks already placed and started monuments are untouched. Rollback: set ord back to babel 1, colosseum 2, petra 3, colossus 4, great_wall 5
-- (two steps, as below, because ord is unique).
UPDATE community_builds SET ord = ord + 10;
UPDATE community_builds SET ord = CASE slug WHEN 'babel' THEN 1 WHEN 'petra' THEN 2 WHEN 'colossus' THEN 3 WHEN 'great_wall' THEN 4 WHEN 'colosseum' THEN 5 END;

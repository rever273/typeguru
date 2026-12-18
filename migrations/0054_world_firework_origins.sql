-- Nullable so clients can ignore clocks written before origins existed.
ALTER TABLE world_celebrations ADD COLUMN x INTEGER;
ALTER TABLE world_celebrations ADD COLUMN y INTEGER;
ALTER TABLE world_celebrations ADD COLUMN z INTEGER;

-- Seek through standing ground blocks by action ID without scanning or sorting the map.
CREATE INDEX world_firework_ground ON world_blocks(id, x, z)
WHERE y = 0 AND slot = 0 AND type NOT IN ('rowboat', 'sailboat', 'buoy');

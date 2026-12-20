-- D205: plants and stones standing on a monument's land open with the land when the monument is finished (core monumentStructure).
-- Babel was finished before this rule: its 71 columns holding only palms and flowers leave the reservation now, and only if Babel is
-- finished (a later finish opens them through the queue run). Rollback: re-insert them with slug 'babel'.
DELETE FROM community_reserved
WHERE slug = 'babel'
  AND EXISTS (SELECT 1 FROM community_builds WHERE slug = 'babel' AND finished_at IS NOT NULL)
  AND (x, z) IN (VALUES
  (-169, 3), (-169, 2), (-165, -5), (-167, -1), (-165, -12), (-166, -13), (-161, -13), (-162, -13),
  (-162, -10), (-157, -20), (-156, -20), (-158, -20), (-157, -19), (-149, -26), (-149, -22), (-150, -25),
  (-152, -21), (-147, -23), (-150, -20), (-148, -23), (-143, -26), (-137, -25), (-138, -24), (-141, -28),
  (-131, -26), (-137, -24), (-128, -23), (-109, -14), (-114, -15), (-113, -14), (-108, -9), (-107, -6),
  (-99, -8), (-106, -3), (-101, -1), (-99, 3), (-104, -4), (-100, 0), (-102, 10), (-104, 14),
  (-102, 13), (-100, 16), (-100, 19), (-104, 18), (-104, 25), (-106, 27), (-114, 36), (-114, 34),
  (-115, 35), (-119, 36), (-141, 39), (-139, 45), (-136, 41), (-142, 46), (-143, 41), (-150, 41),
  (-154, 44), (-151, 41), (-155, 33), (-153, 42), (-161, 39), (-154, 43), (-163, 34), (-151, 34),
  (-158, 32), (-154, 34), (-164, 31), (-160, 26), (-158, 29), (-166, 13), (-167, 10)
  );

-- Two buildings made by hand in TypeWorld are kept like a finished monument (owner's request, 2026-12-22): Minas Tirith and the Eiffel Tower.
-- The columns of their structure (a block above the ground other than a plant or a stone, read from production) are reserved, so the world
-- trigger refuses any build, destroy or undo there, an administrator's too. The land round them stays open. The same runs along x are in
-- packages/core/src/community/kept.ts (the outline the page draws); a test keeps the two equal.
-- Rollback: DELETE FROM community_reserved WHERE slug IN ('minas_tirith', 'eiffel_tower');

WITH RECURSIVE runs(z, x0, x1) AS (VALUES
    (-93, 106, 147), (-92, 106, 147), (-91, 104, 147), (-90, 104, 147), (-89, 103, 147), (-88, 103, 147), (-87, 103, 147), (-86, 103, 147),
    (-85, 103, 147), (-84, 103, 147), (-83, 103, 147), (-82, 103, 147), (-81, 103, 147), (-80, 103, 147), (-79, 103, 147), (-78, 103, 147),
    (-77, 103, 147), (-76, 104, 147), (-75, 104, 147), (-74, 101, 149), (-73, 101, 149), (-72, 102, 148), (-71, 102, 148), (-70, 102, 148),
    (-69, 102, 148), (-68, 102, 148), (-67, 102, 148), (-66, 103, 147), (-65, 103, 147), (-64, 103, 147), (-63, 104, 146), (-62, 104, 146),
    (-61, 105, 145), (-60, 105, 145), (-59, 106, 144), (-58, 107, 143), (-57, 108, 142), (-56, 109, 141), (-55, 110, 140), (-54, 111, 139),
    (-53, 112, 138), (-52, 114, 136), (-51, 116, 134), (-50, 119, 131), (-49, 124, 126), (-48, 125, 125), (-44, 119, 123), (-44, 126, 131)
), cells(z, x, x1) AS (SELECT z, x0, x1 FROM runs UNION ALL SELECT z, x + 1, x1 FROM cells WHERE x < x1)
INSERT OR IGNORE INTO community_reserved(x, z, slug) SELECT x, z, 'minas_tirith' FROM cells;

WITH RECURSIVE runs(z, x0, x1) AS (VALUES
    (83, 65, 68), (83, 71, 71), (83, 75, 75), (83, 79, 79), (83, 82, 85), (84, 65, 69), (84, 81, 85), (85, 65, 71), (85, 79, 85), (86, 65, 74),
    (86, 76, 85), (87, 66, 84), (88, 67, 83), (89, 65, 65), (89, 67, 83), (89, 85, 85), (90, 68, 82), (91, 68, 82), (92, 68, 82), (93, 65, 65),
    (93, 69, 81), (93, 85, 85), (94, 68, 82), (95, 68, 82), (96, 68, 82), (97, 65, 65), (97, 67, 83), (97, 85, 85), (98, 67, 83), (99, 66, 84),
    (100, 65, 74), (100, 76, 85), (101, 65, 71), (101, 79, 85), (102, 65, 69), (102, 81, 85), (103, 65, 68), (103, 71, 71), (103, 75, 75),
    (103, 79, 79), (103, 82, 85), (104, 73, 73), (104, 76, 76)
), cells(z, x, x1) AS (SELECT z, x0, x1 FROM runs UNION ALL SELECT z, x + 1, x1 FROM cells WHERE x < x1)
INSERT OR IGNORE INTO community_reserved(x, z, slug) SELECT x, z, 'eiffel_tower' FROM cells;

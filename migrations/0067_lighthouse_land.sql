-- D237: one rule for every shared building. The lighthouse was finished before it with all columns of its blueprint reserved; the columns with only
-- a plant or a stone are part of the island and open with it, as at Babel (0057). The walls stay reserved; the row round them is kept by the
-- Worker (sharedRule in packages/core), not by this table. Only where the lighthouse is finished; a later finish reserves the walls alone.
-- No trigger changes. Apply it with the Worker of the same release. Rollback: insert the cells again with slug 'lighthouse'.
DELETE FROM community_reserved
WHERE slug = 'lighthouse'
  AND EXISTS (SELECT 1 FROM community_ideas WHERE id = 'lighthouse' AND status = 'done')
  AND (x, z) IN (VALUES (-98, 87), (-92, 88), (-106, 90), (-88, 91), (-109, 93), (-86, 95), (-110, 96), (-109, 98), (-87, 98), (-86, 101), (-107, 102), (-89, 102), (-104, 104));

-- D211: the version of a community idea's cells. It rises with every change of one of the blueprint's cells and with every count, so the Worker can
-- keep the list of missing cells in the edge cache under it (a page asks for the list now and then): one row is read per call, and the list cannot be
-- older than the version it is keyed by. Existing rows start at 0. No trigger and no other table changes.
-- Rollback: nothing needs it (an older Worker ignores the column); SQLite 3.35+ can drop it with ALTER TABLE community_ideas DROP COLUMN cells_ver.
ALTER TABLE community_ideas ADD COLUMN cells_ver INTEGER NOT NULL DEFAULT 0;

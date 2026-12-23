-- D226: removing other people's blocks by what they are part of, putting removed blocks back, and the administrator's history of a place.
-- Apply BEFORE the Worker that uses it (that Worker writes `solid`); the Worker before it works with this schema too.
-- No trigger changes. The numbers of the rules are in packages/core/src/worldCare.ts; foreign_destroy_limit stays the trigger's ceiling. It is NOT
-- raised here: it is the only limit the older Worker knows. The new Worker's daily clean-up raises it from 15 (cleanup.ts).
-- Rollback: UPDATE world_meta SET foreign_destroy_limit = 15 WHERE id = 1 right AFTER the older Worker is live, DROP TABLE world_removal_marks,
-- DROP INDEX world_actions_place, DROP INDEX world_actions_lost. The column may stay.

-- 1: the removed block was part of somebody's building (counted against its own, smaller daily limit)
ALTER TABLE world_actions ADD COLUMN solid INTEGER NOT NULL DEFAULT 0 CHECK (solid IN (0, 1));

-- the history of a cell and of a place
CREATE INDEX world_actions_place ON world_actions(x, z, y, id);
-- what other people removed of a person's blocks
CREATE INDEX world_actions_lost ON world_actions(block_creator, id) WHERE foreign_destroy = 1;

-- an author put back blocks of a building that this person had removed: one row per pair, the newest time
CREATE TABLE world_removal_marks (
  owner_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  PRIMARY KEY (owner_id, author_id)
) WITHOUT ROWID;

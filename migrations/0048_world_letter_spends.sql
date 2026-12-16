-- D191 (TG_014 stage 4): rare pieces are paid with album letters, per placement (plus 1 point, the action's usual positive price).
-- The build's batch takes the letters from world_letter_album (its CHECK count >= 0 refuses an overdraft, which rolls the whole build
-- back) and records here what was paid, so an undo of that build within its minute gives exactly those letters back. A removal after
-- the minute returns nothing.
-- action_id is the build's world_actions id (= the block id). No FK to world_actions: the audit rows may be anonymised independently.
-- Rollback (after reverting the Worker): DROP TABLE world_letter_spends;
CREATE TABLE world_letter_spends (
  action_id INTEGER PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  paid_json TEXT NOT NULL CHECK (json_valid(paid_json)),
  created_ms INTEGER NOT NULL
);
CREATE INDEX world_letter_spends_owner ON world_letter_spends(owner_id);

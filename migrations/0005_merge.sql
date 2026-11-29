-- Migration 0005: guest -> account merge (TG_005, decisions D56-D66).
-- A signed-in person who practised as a guest keeps that progress: the raw facts (finished lessons and their XP rows) are MOVED from the guest
-- owner G to the account owner U in keyset-free pages, then U's state is rebuilt from all of U's raw facts (the existing resumable rebuild).
-- Nothing is copied, so XP cannot be paid twice; nothing is added together, so smoothing sees one ordered history.
-- Changes
--   merges                 the lock and the progress of one merge: PK guest_id means a guest can be merged at most once, ever, into one account.
--                          status pending -> moving -> rebuilding -> done. cursor = number of lessons moved so far (informational).
--   owners.merged_into     the account the guest was merged into (set together with the merge row); a guest with it is no guest any more:
--                          the Worker ignores its cookie and key_lessons refuses new rows for it. The owner row stays as a tombstone, so the
--                          guest id can never be reused.
--   owners.merged_at       set in the final batch of the merge.
--   key_lessons_frozen, key_lessons_identity, xp_events_no_update   replaced: the owner_id of a FINISHED lesson / of an XP row may change ONLY
--                          from the guest G to the account U while merges(G).status = 'moving' and owners(G).merged_into = U, and U is not being
--                          deleted; every other column stays fixed. Any other update is refused exactly as before.
--   key_lessons_no_merged_insert  a merged guest takes no new lessons (a request that raced the merge).
-- Rollback (derived and merge bookkeeping only; moved rows stay with the account, they are NOT moved back):
--   DROP TRIGGER key_lessons_no_merged_insert; DROP TRIGGER key_lessons_frozen; DROP TRIGGER key_lessons_identity; DROP TRIGGER xp_events_no_update;
--   then recreate key_lessons_frozen / key_lessons_identity / xp_events_no_update as in migrations 0001 and 0002; DROP TABLE merges;
--   (guests that were merged lose their tombstone with the columns below: they become empty, live guests again; their cookies work, their data is the account's)
--   ALTER TABLE owners DROP COLUMN merged_at; ALTER TABLE owners DROP COLUMN merged_into;
--   DELETE FROM d1_migrations WHERE name = '0005_merge.sql';
-- Do not edit after it has been applied anywhere; add a new numbered migration instead.

CREATE TABLE merges (
  guest_id    TEXT PRIMARY KEY NOT NULL,
  user_id     TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('pending','moving','rebuilding','done')),
  cursor      TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  finished_at TEXT
) WITHOUT ROWID;
CREATE INDEX merges_user ON merges(user_id);

ALTER TABLE owners ADD COLUMN merged_into TEXT;
ALTER TABLE owners ADD COLUMN merged_at TEXT;

DROP TRIGGER key_lessons_frozen;
CREATE TRIGGER key_lessons_frozen BEFORE UPDATE ON key_lessons
WHEN OLD.status <> 'active' AND NOT (
  NEW.owner_id IS NOT OLD.owner_id
  AND EXISTS (SELECT 1 FROM merges m JOIN owners g ON g.id = m.guest_id
              WHERE m.guest_id = OLD.owner_id AND m.user_id = NEW.owner_id AND m.status = 'moving' AND g.merged_into = NEW.owner_id)
  AND NOT EXISTS (SELECT 1 FROM owners u WHERE u.id = NEW.owner_id AND u.deleting_at IS NOT NULL)
  AND NEW.id IS OLD.id AND NEW.status IS OLD.status AND NEW.rules_version IS OLD.rules_version AND NEW.target_cpm IS OLD.target_cpm
  AND NEW.keys_json IS OLD.keys_json AND NEW.text_json IS OLD.text_json AND NEW.started_at IS OLD.started_at AND NEW.ended_at IS OLD.ended_at
  AND NEW.active_ms IS OLD.active_ms AND NEW.chars_typed IS OLD.chars_typed AND NEW.errors IS OLD.errors AND NEW.best_char_streak IS OLD.best_char_streak
  AND NEW.facts_version IS OLD.facts_version AND NEW.facts_json IS OLD.facts_json AND NEW.pairs_json IS OLD.pairs_json AND NEW.local_day IS OLD.local_day
)
BEGIN SELECT RAISE(ABORT, 'a finished Key Builder lesson never changes'); END;

DROP TRIGGER key_lessons_identity;
CREATE TRIGGER key_lessons_identity BEFORE UPDATE ON key_lessons
WHEN NEW.id IS NOT OLD.id OR NEW.rules_version IS NOT OLD.rules_version OR NEW.target_cpm IS NOT OLD.target_cpm
  OR NEW.keys_json IS NOT OLD.keys_json OR NEW.text_json IS NOT OLD.text_json OR NEW.started_at IS NOT OLD.started_at
  OR NEW.active_ms < OLD.active_ms OR NEW.chars_typed < OLD.chars_typed OR NEW.errors < OLD.errors
  -- the owner changes only in a merge page (the frozen trigger above has already checked the merge for a finished lesson; an active one never moves)
  OR (NEW.owner_id IS NOT OLD.owner_id AND (OLD.status = 'active'
      OR NOT EXISTS (SELECT 1 FROM merges m JOIN owners g ON g.id = m.guest_id
                     WHERE m.guest_id = OLD.owner_id AND m.user_id = NEW.owner_id AND m.status = 'moving' AND g.merged_into = NEW.owner_id)))
BEGIN SELECT RAISE(ABORT, 'key_lessons: identity is fixed and counters only grow'); END;

DROP TRIGGER xp_events_no_update;
CREATE TRIGGER xp_events_no_update BEFORE UPDATE ON xp_events
WHEN NOT (
  NEW.owner_id IS NOT OLD.owner_id
  AND EXISTS (SELECT 1 FROM merges m JOIN owners g ON g.id = m.guest_id
              WHERE m.guest_id = OLD.owner_id AND m.user_id = NEW.owner_id AND m.status = 'moving' AND g.merged_into = NEW.owner_id)
  AND NOT EXISTS (SELECT 1 FROM owners u WHERE u.id = NEW.owner_id AND u.deleting_at IS NOT NULL)
  AND NEW.id IS OLD.id AND NEW.lesson_id IS OLD.lesson_id AND NEW.amount IS OLD.amount AND NEW.rule_version IS OLD.rule_version AND NEW.created_at IS OLD.created_at
)
BEGIN SELECT RAISE(ABORT, 'xp_events is append-only'); END;

CREATE TRIGGER key_lessons_no_merged_insert BEFORE INSERT ON key_lessons
WHEN EXISTS (SELECT 1 FROM owners o WHERE o.id = NEW.owner_id AND o.merged_into IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'this guest was merged into an account'); END;

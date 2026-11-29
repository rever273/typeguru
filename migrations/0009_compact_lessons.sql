-- Migration 0009 (TG_008 follow-up, D99): the issued text of a lesson is needed only while the lesson is active (it is what the completion is
-- validated against). When the lesson finishes (completed or interrupted) the Worker now writes text_json = '[]' (valid JSON, NOT NULL stays), which takes
-- about 740 bytes out of a row of 2.1 KB, so a 4 KB page holds several finished lessons instead of one. This relaxes ONE rule of the identity
-- trigger: text_json may change, and only from the issued text to '[]', in the transition active -> completed / interrupted. Every other change of a
-- finished lesson is still refused by key_lessons_frozen (migration 0005), the raw facts stay append-only.
-- The new per-lesson fact encodings (facts_version 2, factsCodec.ts) need no schema change: the columns hold JSON strings, version 1 rows (arrays)
-- stay readable.
-- No rollback by itself: an older Worker cannot read the compact facts or reports and derives guest owners differently, so going back
-- needs the conversion described in decision D99 and docs/deployment.md. Never recreate the trigger without the rules of later migrations.
-- Do not edit after it has been applied anywhere; add a new numbered migration instead.

DROP TRIGGER key_lessons_identity;
CREATE TRIGGER key_lessons_identity BEFORE UPDATE ON key_lessons
WHEN NEW.id IS NOT OLD.id OR NEW.rules_version IS NOT OLD.rules_version OR NEW.target_cpm IS NOT OLD.target_cpm
  OR NEW.keys_json IS NOT OLD.keys_json OR NEW.started_at IS NOT OLD.started_at
  -- the issued text is dropped when the lesson finishes, and only then, and only to the empty list
  OR (NEW.text_json IS NOT OLD.text_json AND NOT (OLD.status = 'active' AND NEW.status IN ('completed', 'interrupted') AND NEW.text_json = '[]'))
  OR NEW.active_ms < OLD.active_ms OR NEW.chars_typed < OLD.chars_typed OR NEW.errors < OLD.errors
  -- the owner changes only in a merge page (the frozen trigger has already checked the merge for a finished lesson; an active one never moves)
  OR (NEW.owner_id IS NOT OLD.owner_id AND (OLD.status = 'active'
      OR NOT EXISTS (SELECT 1 FROM merges m JOIN owners g ON g.id = m.guest_id
                     WHERE m.guest_id = OLD.owner_id AND m.user_id = NEW.owner_id AND m.status = 'moving' AND g.merged_into = NEW.owner_id)))
BEGIN SELECT RAISE(ABORT, 'key_lessons: identity is fixed and counters only grow'); END;

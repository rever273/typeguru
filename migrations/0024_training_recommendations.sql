-- Additive. Disable recommendations independently of the lesson facts and retain these columns on rollback.
ALTER TABLE owner_settings ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE owner_settings ADD COLUMN recommendation_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(recommendation_json));
ALTER TABLE owner_state ADD COLUMN legacy_open TEXT NOT NULL DEFAULT '';
ALTER TABLE key_lessons ADD COLUMN practice_config TEXT;
ALTER TABLE key_lessons ADD COLUMN opened_json TEXT CHECK (opened_json IS NULL OR json_valid(opened_json));

CREATE TRIGGER training_lesson_facts BEFORE UPDATE ON key_lessons
WHEN NEW.practice_config IS NOT OLD.practice_config
  OR (NEW.opened_json IS NOT OLD.opened_json AND NOT (OLD.status = 'active' AND NEW.status = 'completed' AND OLD.opened_json IS NULL))
BEGIN SELECT RAISE(ABORT, 'training lesson facts are immutable'); END;

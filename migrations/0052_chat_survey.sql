-- Rollback: remove the survey routes before dropping the trigger and table.
CREATE TABLE chat_survey (
  owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  shown_at INTEGER NOT NULL,
  responded_at INTEGER,
  score INTEGER CHECK (score BETWEEN 1 AND 5),
  lessons INTEGER,
  practice_ms INTEGER,
  project_days INTEGER,
  comment TEXT CHECK (length(comment) BETWEEN 1 AND 500),
  PRIMARY KEY (owner_id, question)
) WITHOUT ROWID;

-- Keep the account's response if both profiles answered. An answer or skip
-- takes precedence over a row that only records an impression.
CREATE TRIGGER chat_survey_merge AFTER UPDATE OF merged_at ON owners
WHEN OLD.merged_at IS NULL AND NEW.merged_at IS NOT NULL AND NEW.merged_into IS NOT NULL
BEGIN
  INSERT INTO chat_survey
  SELECT NEW.merged_into, question, shown_at, responded_at, score,
         lessons, practice_ms, project_days, comment
  FROM chat_survey WHERE owner_id = NEW.id
  ON CONFLICT(owner_id, question) DO UPDATE SET
    shown_at = min(chat_survey.shown_at, excluded.shown_at),
    responded_at = excluded.responded_at, score = excluded.score,
    lessons = excluded.lessons, practice_ms = excluded.practice_ms,
    project_days = excluded.project_days, comment = excluded.comment
  WHERE chat_survey.responded_at IS NULL;
  DELETE FROM chat_survey WHERE owner_id = NEW.id;
END;

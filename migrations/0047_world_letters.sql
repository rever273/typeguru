-- TG_014: the letter album. Practice after a home is finished makes letters appear around it; the owner picks them up into an album.
-- world_letter_progress: per account and typing language, the last folded lesson (ended_at) and the per-letter carry of clean hits. A row
--   is created with the time it is first seen (counting starts then, never retroactively); the minute cron folds new completed lessons.
-- world_letter_drops: letters lying around a home (at most 15 a home, checked in the insert). Only the letter is stored; every page places
--   it from its id over the plot's free cells. A drop goes when it is picked up (it moves into the album) or after three days.
-- world_letter_album: picked-up letters per account, language and letter.
-- Rollback (after reverting the Worker): DROP TABLE world_letter_album; DROP TABLE world_letter_drops; DROP TABLE world_letter_progress;
CREATE TABLE world_letter_progress (
  owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  lang TEXT NOT NULL CHECK (lang IN ('en', 'ru', 'es')),
  cursor_at TEXT NOT NULL,
  carry_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(carry_json)),
  rules_version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (owner_id, lang)
) WITHOUT ROWID;

CREATE TABLE world_letter_drops (
  -- AUTOINCREMENT: an id is never reused, so a page holding an old drop never animates or collects a newer one under it
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  home_id INTEGER NOT NULL REFERENCES world_homes(id) ON DELETE CASCADE,
  lang TEXT NOT NULL CHECK (lang IN ('en', 'ru', 'es')),
  letter TEXT NOT NULL CHECK (length(letter) = 1),
  created_ms INTEGER NOT NULL
);
CREATE INDEX world_letter_drops_home ON world_letter_drops(home_id, created_ms);
CREATE INDEX world_letter_drops_owner ON world_letter_drops(owner_id, created_ms);
CREATE INDEX world_letter_drops_age ON world_letter_drops(created_ms);

CREATE TABLE world_letter_album (
  owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  lang TEXT NOT NULL CHECK (lang IN ('en', 'ru', 'es')),
  letter TEXT NOT NULL CHECK (length(letter) = 1),
  count INTEGER NOT NULL CHECK (count >= 0),
  PRIMARY KEY (owner_id, lang, letter)
) WITHOUT ROWID;

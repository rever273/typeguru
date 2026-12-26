-- TG_022, D267: the letter album takes every typing language, not only en, ru and es. The three tables of 0047 are made again with the general rule
-- for a language ID (as 0027 did for the lessons); rows, ids and indexes stay. The AUTOINCREMENT counter goes with the drops, so an id is never used twice.
-- Rollback: none needed, an older Worker works with the wider tables.
CREATE TABLE world_letter_progress_next (
  owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  lang TEXT NOT NULL CHECK (length(lang) BETWEEN 2 AND 32 AND lang NOT GLOB '*[^a-z0-9-]*'),
  cursor_at TEXT NOT NULL,
  carry_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(carry_json)),
  rules_version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (owner_id, lang)
) WITHOUT ROWID;
INSERT INTO world_letter_progress_next (owner_id, lang, cursor_at, carry_json, rules_version) SELECT owner_id, lang, cursor_at, carry_json, rules_version FROM world_letter_progress;
DROP TABLE world_letter_progress;
ALTER TABLE world_letter_progress_next RENAME TO world_letter_progress;

CREATE TABLE world_letter_drops_next (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  home_id INTEGER NOT NULL REFERENCES world_homes(id) ON DELETE CASCADE,
  lang TEXT NOT NULL CHECK (length(lang) BETWEEN 2 AND 32 AND lang NOT GLOB '*[^a-z0-9-]*'),
  letter TEXT NOT NULL CHECK (length(letter) = 1),
  created_ms INTEGER NOT NULL
);
INSERT INTO sqlite_sequence (name, seq) SELECT 'world_letter_drops_next', seq FROM sqlite_sequence WHERE name = 'world_letter_drops';
INSERT INTO world_letter_drops_next (id, owner_id, home_id, lang, letter, created_ms) SELECT id, owner_id, home_id, lang, letter, created_ms FROM world_letter_drops;
DROP TABLE world_letter_drops;
ALTER TABLE world_letter_drops_next RENAME TO world_letter_drops;
CREATE INDEX world_letter_drops_home ON world_letter_drops(home_id, created_ms);
CREATE INDEX world_letter_drops_owner ON world_letter_drops(owner_id, created_ms);
CREATE INDEX world_letter_drops_age ON world_letter_drops(created_ms);

CREATE TABLE world_letter_album_next (
  owner_id TEXT NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
  lang TEXT NOT NULL CHECK (length(lang) BETWEEN 2 AND 32 AND lang NOT GLOB '*[^a-z0-9-]*'),
  letter TEXT NOT NULL CHECK (length(letter) = 1),
  count INTEGER NOT NULL CHECK (count >= 0),
  PRIMARY KEY (owner_id, lang, letter)
) WITHOUT ROWID;
INSERT INTO world_letter_album_next (owner_id, lang, letter, count) SELECT owner_id, lang, letter, count FROM world_letter_album;
DROP TABLE world_letter_album;
ALTER TABLE world_letter_album_next RENAME TO world_letter_album;

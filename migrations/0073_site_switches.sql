-- D276: switches of the whole site that an administrator turns in Settings. The first one is 'game_banner' (the banner of the owner's game under
-- the practice page). A switch without a row is off, so nothing changes until somebody turns it on.
-- Apply BEFORE the Worker that reads it. Rollback: the Worker first, then DROP TABLE site_switches and its row in d1_migrations.
CREATE TABLE site_switches (
  name TEXT PRIMARY KEY CHECK (length(name) BETWEEN 1 AND 40),
  is_on INTEGER NOT NULL CHECK (is_on IN (0, 1)),
  updated_at TEXT NOT NULL
) WITHOUT ROWID;

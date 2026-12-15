-- TG_013 stage 4: protected home plots of TypeWorld.
-- world_homes: at most one row per account (owner_id UNIQUE). A plot is first 'pending' (a design the account chose; it protects NOTHING and
-- expires by itself), becomes 'building' with the first accepted paid build inside its core (the trigger below, in the same transaction as
-- that build), and later 'completed' (stage 6; never expires). Only 'building' (until expires_ms) and 'completed' plots protect their
-- rectangle (the footprint plus the yard, every height): world_home_guard refuses a build, destroy or undo there by anybody else.
-- An unfinished plot's protection ends by itself when expires_ms passes (every lookup compares it with the action's own time: no cron, no
-- scan); the row and every placed block stay. Meaningful progress (a paid hand build inside the core, by the owner, while unexpired)
-- moves expires_ms to progress time + ttl_ms; reads, retries and presence never do.
-- world_home_chunks: the chunks a plot touches (at most four), so every lookup is one indexed read of a few rows, never a scan.
-- Raw world_actions are never rewritten: this table is the plot's own metadata with its own `revision`.
-- Rollback: DROP TRIGGER world_home_guard (only after no 'building'/'completed' plot must stay protected: until then keep the guard and
-- the tables, and never run an older Worker that writes world_actions without it), then DROP TRIGGER world_home_progress,
-- world_homes_activate_overlap and DROP TABLE world_home_chunks, world_homes. Placed blocks stay.

CREATE TABLE world_homes (
  id INTEGER PRIMARY KEY,
  -- the opaque public key (the only identifier a public answer carries)
  home_key TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL UNIQUE,
  -- the idempotency key of the start that made this row
  start_request_id TEXT NOT NULL,
  recipe_version INTEGER NOT NULL,
  recipe_json TEXT NOT NULL,
  -- the world cell of the plan's own (0, 0)
  origin_x INTEGER NOT NULL,
  origin_z INTEGER NOT NULL,
  -- the protected rectangle: the footprint plus the yard
  min_x INTEGER NOT NULL,
  max_x INTEGER NOT NULL,
  min_z INTEGER NOT NULL,
  max_z INTEGER NOT NULL,
  -- the footprint alone: only a build here starts or extends the plot
  core_min_x INTEGER NOT NULL,
  core_max_x INTEGER NOT NULL,
  core_min_z INTEGER NOT NULL,
  core_max_z INTEGER NOT NULL,
  -- the chunk range of the rectangle
  cx0 INTEGER NOT NULL,
  cx1 INTEGER NOT NULL,
  cz0 INTEGER NOT NULL,
  cz1 INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'building', 'completed')),
  -- how long an unfinished plot stays protected after its last progress (written by the Worker from one tunable)
  ttl_ms INTEGER NOT NULL CHECK (ttl_ms > 0),
  created_ms INTEGER NOT NULL,
  last_progress_ms INTEGER NOT NULL,
  -- pending: when the unclaimed choice lapses; building: when protection lapses; completed: NULL
  expires_ms INTEGER,
  -- stage 6 fills these
  tree_species TEXT,
  tree_x INTEGER,
  tree_z INTEGER,
  completed_ms INTEGER,
  revision INTEGER NOT NULL DEFAULT 1,
  CHECK (min_x <= core_min_x AND core_max_x <= max_x AND min_z <= core_min_z AND core_max_z <= max_z),
  CHECK (max_x - min_x < 32 AND max_z - min_z < 32),
  CHECK ((status = 'completed') = (expires_ms IS NULL))
);

CREATE TABLE world_home_chunks (
  cx INTEGER NOT NULL,
  cz INTEGER NOT NULL,
  home_id INTEGER NOT NULL REFERENCES world_homes(id) ON DELETE CASCADE,
  PRIMARY KEY (cx, cz, home_id)
) WITHOUT ROWID;
CREATE INDEX world_home_chunks_home ON world_home_chunks(home_id);

-- nobody else builds, destroys or undoes inside a protecting plot (an administrator in explicit admin mode, rule 'admin', and the monument
-- queue run, community = 1, are the only ways in)
CREATE TRIGGER world_home_guard BEFORE INSERT ON world_actions
WHEN NEW.community = 0 AND NEW.rule IS NOT 'admin'
BEGIN
  SELECT RAISE(ABORT, 'HOME_PROTECTED') WHERE EXISTS (
    SELECT 1 FROM world_home_chunks c JOIN world_homes h ON h.id = c.home_id
    WHERE c.cx = NEW.cx AND c.cz = NEW.cz
      AND NEW.x BETWEEN h.min_x AND h.max_x AND NEW.z BETWEEN h.min_z AND h.max_z
      AND h.owner_id <> NEW.owner_id
      AND NOT (NEW.kind IN ('undo', 'destroy') AND NEW.block_creator IS NEW.owner_id)
      AND h.status IN ('building', 'completed') AND (h.expires_ms IS NULL OR h.expires_ms > NEW.created_ms));
END;

-- two plots never protect overlapping rectangles: the moment a pending plot would start protecting, no other protecting plot may overlap it
-- (SQLite runs writes one at a time, so of two simultaneous claims exactly one commits; the other's build is rolled back with it)
CREATE TRIGGER world_homes_activate_overlap BEFORE UPDATE OF status ON world_homes
WHEN NEW.status = 'building' AND OLD.status = 'pending'
BEGIN
  SELECT RAISE(ABORT, 'PLOT_TAKEN') WHERE EXISTS (
    SELECT 1 FROM world_home_chunks c JOIN world_homes h ON h.id = c.home_id
    WHERE c.cx BETWEEN NEW.cx0 AND NEW.cx1 AND c.cz BETWEEN NEW.cz0 AND NEW.cz1
      AND h.id <> NEW.id AND h.status IN ('building', 'completed') AND (h.expires_ms IS NULL OR h.expires_ms > NEW.last_progress_ms)
      AND h.min_x <= NEW.max_x AND h.max_x >= NEW.min_x AND h.min_z <= NEW.max_z AND h.max_z >= NEW.min_z);
END;

-- the first accepted paid hand build in the core of a pending plot starts its protection; later ones (while it still protects) extend it
CREATE TRIGGER world_home_progress AFTER INSERT ON world_actions
WHEN NEW.kind = 'build' AND NEW.community = 0 AND NEW.price > 0 AND NEW.rule IS NOT 'admin'
BEGIN
  UPDATE world_homes SET status = 'building', last_progress_ms = NEW.created_ms, expires_ms = NEW.created_ms + ttl_ms, revision = revision + 1
  WHERE owner_id = NEW.owner_id AND status = 'pending' AND expires_ms > NEW.created_ms
    AND NEW.x BETWEEN core_min_x AND core_max_x AND NEW.z BETWEEN core_min_z AND core_max_z;
  UPDATE world_homes SET last_progress_ms = NEW.created_ms, expires_ms = NEW.created_ms + ttl_ms, revision = revision + 1
  WHERE owner_id = NEW.owner_id AND status = 'building' AND expires_ms > NEW.created_ms AND last_progress_ms < NEW.created_ms
    AND NEW.x BETWEEN core_min_x AND core_max_x AND NEW.z BETWEEN core_min_z AND core_max_z;
END;

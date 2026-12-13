-- TG_012 / D168: shared monuments of TypeWorld, built by everybody's lessons.
-- community_builds: the campaign, one row per monument with its reserved zone (equal to packages/core MONUMENTS; a test keeps them equal).
-- A monument starts when the Worker's queue run finds the previous one finished; total and price are set then, from the core cell list.
-- community_queue: the characters of completed lessons waiting for the next run (a row per lesson, written in the completion batch).
-- community_shares: per monument and owner, the characters given, the blocks placed with them and the remainder below one block.
-- Nobody builds, destroys or undoes on a monument's columns, or in its rectangle before its design is approved (the administrator included); the queue run places its blocks marked community = 1
-- (a new column: the CHECK of `rule` cannot be widened in place), which the check trigger leaves alone and which move no points and count
-- in nobody's builder figures.
-- Rollback: recreate world_actions_fixed and world_action_check from 0029_world_decor_slots.sql and world_action_apply from 0032_world_builder_pace.sql,
-- then DROP INDEX world_actions_hand_builds and DROP TABLE community_reserved, community_shares, community_queue, community_builds. Placed blocks stay
-- (community = 1 in world_actions), but without community_reserved the old code takes a monument block signed with an account for that account's
-- own: it could remove it at half the monument price, or undo it for a refund within 75 s of its placing. Before a rollback, stop the cron and
-- consider re-signing those blocks to nobody (UPDATE world_blocks SET creator_id = NULL WHERE id IN (SELECT id FROM world_actions WHERE community = 1)).

CREATE TABLE community_builds (
  slug TEXT PRIMARY KEY NOT NULL,
  ord INTEGER NOT NULL UNIQUE,
  x0 INTEGER NOT NULL,
  z0 INTEGER NOT NULL,
  x1 INTEGER NOT NULL,
  z1 INTEGER NOT NULL,
  total INTEGER CHECK (total IS NULL OR total > 0),
  price INTEGER CHECK (price IS NULL OR price > 0),
  placed INTEGER NOT NULL DEFAULT 0 CHECK (placed >= 0),
  -- every queue run raises it by exactly one (the trigger below), so two runs that read the same state cannot both commit
  run INTEGER NOT NULL DEFAULT 0,
  -- when the columns of its approved design were reserved (from then on its rectangle no longer is)
  reserved_at TEXT,
  started_at TEXT,
  finished_at TEXT
);
CREATE TRIGGER community_builds_run BEFORE UPDATE OF run ON community_builds
WHEN NEW.run <> OLD.run + 1
BEGIN SELECT RAISE(ABORT, 'COMMUNITY_RUN_RACE'); END;

INSERT INTO community_builds(slug, ord, x0, z0, x1, z1) VALUES
  ('babel', 1, -173, -35, -92, 49),
  ('colosseum', 2, -77, 89, 12, 164),
  ('petra', 3, 73, 112, 127, 178),
  ('colossus', 4, 78, -24, 174, 61),
  ('great_wall', 5, -98, -144, 166, -69);

-- the columns of approved monuments (their land and everything on it), written by the queue run once a design is approved; until then
-- the monument's whole rectangle is reserved (community_builds.reserved_at IS NULL)
CREATE TABLE community_reserved (
  x INTEGER NOT NULL,
  z INTEGER NOT NULL,
  slug TEXT NOT NULL,
  PRIMARY KEY (x, z)
) WITHOUT ROWID;

CREATE TABLE community_queue (
  -- a plain rowid (no AUTOINCREMENT write per lesson): only a queue run and an account deletion delete rows, and a deletion moves the run
  -- counter, so a run whose batch deletes "id <= last read" never removes a row it did not read
  id INTEGER PRIMARY KEY,
  owner_id TEXT NOT NULL,
  chars INTEGER NOT NULL CHECK (chars > 0),
  created_at TEXT NOT NULL
);
CREATE INDEX community_queue_owner ON community_queue(owner_id);

CREATE TABLE community_shares (
  slug TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  chars INTEGER NOT NULL DEFAULT 0 CHECK (chars >= 0),
  blocks INTEGER NOT NULL DEFAULT 0 CHECK (blocks >= 0),
  carry INTEGER NOT NULL DEFAULT 0 CHECK (carry >= 0),
  -- the cell of the newest block placed with this person's characters ("Look" opens the world there)
  last_x INTEGER,
  last_y INTEGER,
  last_z INTEGER,
  PRIMARY KEY (slug, owner_id)
);
CREATE INDEX community_shares_owner ON community_shares(owner_id);

-- the monument being built now (NULL: none): the completion batch reads this one row instead of the campaign table
ALTER TABLE world_meta ADD COLUMN community TEXT;

ALTER TABLE world_actions ADD COLUMN community INTEGER NOT NULL DEFAULT 0 CHECK (community IN (0, 1));
-- a builder's newest hand-built block (the first view of TypeWorld): a person's monument blocks, signed with them and newer, are never walked
CREATE INDEX world_actions_hand_builds ON world_actions(owner_id, id) WHERE kind = 'build' AND community = 0;

-- the fixed columns of 0029 with `community`: raw facts stay as written
DROP TRIGGER IF EXISTS world_actions_fixed;
CREATE TRIGGER world_actions_fixed BEFORE UPDATE ON world_actions
WHEN NEW.id IS NOT OLD.id OR NEW.request_id IS NOT OLD.request_id OR NEW.kind IS NOT OLD.kind OR NEW.x IS NOT OLD.x OR NEW.y IS NOT OLD.y OR NEW.z IS NOT OLD.z
  OR NEW.type IS NOT OLD.type OR NEW.rot IS NOT OLD.rot OR NEW.price IS NOT OLD.price OR NEW.block_id IS NOT OLD.block_id OR NEW.foreign_destroy IS NOT OLD.foreign_destroy
  OR NEW.created_ms IS NOT OLD.created_ms OR NEW.created_at IS NOT OLD.created_at OR NEW.block_created_at IS NOT OLD.block_created_at OR NEW.rule IS NOT OLD.rule OR NEW.slot IS NOT OLD.slot
  OR NEW.community IS NOT OLD.community
  OR (NEW.owner_id IS NOT OLD.owner_id AND NEW.owner_id IS NOT NULL) OR (NEW.block_creator IS NOT OLD.block_creator AND NEW.block_creator IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'world_actions only forgets its people'); END;

-- the check of 0029 (its own blocks of the monument no longer count in an owner's rate limit), skipped for the queue run's own blocks, with the reserved zones
DROP TRIGGER IF EXISTS world_action_check;
CREATE TRIGGER world_action_check BEFORE INSERT ON world_actions
WHEN NEW.community = 0
BEGIN
  SELECT RAISE(ABORT, 'ZONE_RESERVED') WHERE EXISTS (SELECT 1 FROM community_reserved WHERE x = NEW.x AND z = NEW.z)
    OR EXISTS (SELECT 1 FROM community_builds WHERE reserved_at IS NULL AND NEW.x BETWEEN x0 AND x1 AND NEW.z BETWEEN z0 AND z1);
  SELECT RAISE(ABORT, 'NOT_ADMIN') WHERE NEW.rule = 'admin' AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = NEW.owner_id AND role = 'admin');
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.rule = 'restore' AND NEW.kind <> 'destroy';
  SELECT RAISE(ABORT, 'WORLD_READ_ONLY') WHERE NEW.rule IS NOT 'admin' AND (SELECT mode FROM world_meta WHERE id = 1) = 'read_only';
  SELECT RAISE(ABORT, 'WORLD_DESTROY_OFF') WHERE NEW.rule IS NOT 'admin' AND NEW.kind = 'destroy' AND (SELECT mode FROM world_meta WHERE id = 1) = 'no_destroy';
  SELECT RAISE(ABORT, 'WORLD_BLOCKED') WHERE EXISTS (SELECT 1 FROM world_blocked WHERE owner_id = NEW.owner_id);
  SELECT RAISE(ABORT, 'WORLD_RATE_LIMITED') WHERE (SELECT COUNT(*) FROM world_actions WHERE owner_id = NEW.owner_id AND created_ms > NEW.created_ms - 2000 AND community = 0) >= 8;
  SELECT RAISE(ABORT, 'NOT_ENOUGH_POINTS') WHERE NEW.kind <> 'undo' AND NEW.rule IS NOT 'admin' AND COALESCE((SELECT balance FROM world_wallet WHERE owner_id = NEW.owner_id), 0) < NEW.price;
  SELECT RAISE(ABORT, 'ROTATION_INVALID') WHERE NEW.kind = 'build' AND NEW.slot <> 0 AND NEW.slot <> 1 + NEW.rot;
  SELECT RAISE(ABORT, 'CELL_OCCUPIED') WHERE NEW.kind = 'build' AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y = NEW.y AND (slot = 0 OR NEW.slot = 0 OR slot = NEW.slot));
  SELECT RAISE(ABORT, 'FIRST_BLOCK_AT_CENTRE') WHERE NEW.kind = 'build' AND NEW.rule IS NOT 'admin' AND (SELECT land FROM world_meta WHERE id = 1) = 0 AND NOT (NEW.x = 0 AND NEW.y = 0 AND NEW.z = 0);
  SELECT RAISE(ABORT, 'NO_ADJACENT_LAND') WHERE NEW.kind = 'build' AND NEW.rule IS NOT 'admin' AND NEW.y = 0 AND (SELECT land FROM world_meta WHERE id = 1) > 0
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x + 1 AND z = NEW.z AND y = 0)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x - 1 AND z = NEW.z AND y = 0)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z + 1 AND y = 0)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z - 1 AND y = 0);
  SELECT RAISE(ABORT, 'NO_FOUNDATION') WHERE NEW.kind = 'build' AND NEW.y > 0 AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y = 0);
  SELECT RAISE(ABORT, 'NO_SUPPORT') WHERE NEW.kind = 'build' AND NEW.y > 1
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y = NEW.y - 1)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y = NEW.y + 1)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x + 1 AND z = NEW.z AND y = NEW.y)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x - 1 AND z = NEW.z AND y = NEW.y)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z + 1 AND y = NEW.y)
    AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z - 1 AND y = NEW.y);
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'destroy' AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE id = NEW.block_id AND x = NEW.x AND y = NEW.y AND z = NEW.z AND type = NEW.type AND rot = NEW.rot AND creator_id IS NEW.block_creator);
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'destroy' AND NEW.foreign_destroy <> (NEW.block_creator IS NOT NEW.owner_id AND NEW.rule IS NULL);
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.rule = 'restore' AND NEW.block_creator IS NEW.owner_id;
  SELECT RAISE(ABORT, 'FOUNDATION_IN_USE') WHERE NEW.kind = 'destroy' AND NEW.y = 0 AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y > 0);
  SELECT RAISE(ABORT, 'UNDO_EXPIRED') WHERE NEW.kind = 'undo'
    AND NOT EXISTS (SELECT 1 FROM world_actions a WHERE a.id = NEW.block_id AND a.kind = 'build' AND a.owner_id = NEW.owner_id AND a.price = NEW.price AND a.rule IS NEW.rule AND a.created_ms >= NEW.created_ms - 75000);
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'undo' AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE id = NEW.block_id AND x = NEW.x AND y = NEW.y AND z = NEW.z AND type = NEW.type AND rot = NEW.rot AND creator_id IS NEW.owner_id);
  SELECT RAISE(ABORT, 'FOUNDATION_IN_USE') WHERE NEW.kind = 'undo' AND NEW.y = 0 AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y > 0);
  SELECT RAISE(ABORT, 'DESTROY_LIMIT') WHERE NEW.foreign_destroy = 1
    AND (SELECT COUNT(*) FROM world_actions WHERE owner_id = NEW.owner_id AND foreign_destroy = 1 AND created_ms > NEW.created_ms - 86400000) >= (SELECT foreign_destroy_limit FROM world_meta WHERE id = 1);
END;

-- the apply of 0032; a community block moves no points and is in nobody's builder figures (wallet, Builders count)
DROP TRIGGER IF EXISTS world_action_apply;
CREATE TRIGGER world_action_apply AFTER INSERT ON world_actions
BEGIN
  UPDATE world_meta SET
    revision = NEW.id,
    builders = builders + (CASE WHEN NEW.community = 1 THEN 0 ELSE COALESCE((SELECT acted = 0 FROM world_wallet WHERE owner_id = NEW.owner_id), 0) END),
    land = land + (CASE WHEN NEW.y = 0 THEN (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END) ELSE 0 END),
    blocks = blocks + (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END),
    built_total = built_total + (CASE NEW.kind WHEN 'build' THEN 1 WHEN 'undo' THEN -1 ELSE 0 END),
    destroyed_total = destroyed_total + (NEW.kind = 'destroy')
  WHERE id = 1;
  UPDATE world_wallet SET
    balance = balance + (CASE WHEN NEW.rule IS 'admin' THEN 0 WHEN NEW.kind = 'undo' THEN NEW.price ELSE -NEW.price END),
    build_spent = build_spent + (CASE WHEN NEW.rule IS 'admin' THEN 0 WHEN NEW.kind = 'build' THEN NEW.price WHEN NEW.kind = 'undo' THEN -NEW.price ELSE 0 END),
    destroy_spent = destroy_spent + (CASE WHEN NEW.rule IS 'admin' THEN 0 WHEN NEW.kind = 'destroy' THEN NEW.price ELSE 0 END),
    built = built + (CASE NEW.kind WHEN 'build' THEN 1 WHEN 'undo' THEN -1 ELSE 0 END),
    destroyed = destroyed + (NEW.kind = 'destroy'),
    acted = 1,
    active_ms = active_ms + (CASE WHEN NEW.kind = 'build' AND NEW.rule IS NOT 'admin' AND NEW.created_ms - last_build_ms BETWEEN 0 AND 180000 THEN NEW.created_ms - last_build_ms ELSE 0 END),
    gaps = gaps + (CASE WHEN NEW.kind = 'build' AND NEW.rule IS NOT 'admin' AND NEW.created_ms - last_build_ms BETWEEN 0 AND 180000 THEN 1 ELSE 0 END),
    last_build_ms = (CASE WHEN NEW.kind = 'build' AND NEW.rule IS NOT 'admin' THEN NEW.created_ms ELSE last_build_ms END),
    updated_at = NEW.created_at
  WHERE owner_id = NEW.owner_id AND NEW.community = 0;
  INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at, slot)
    SELECT NEW.id, NEW.x, NEW.y, NEW.z, NEW.cx, NEW.cz, NEW.type, NEW.rot, NEW.owner_id, NEW.created_at, NEW.slot WHERE NEW.kind = 'build';
  DELETE FROM world_blocks WHERE NEW.kind IN ('destroy', 'undo') AND id = NEW.block_id;
  INSERT INTO world_chunks(cx, cz, revision, blocks, land)
    VALUES (NEW.cx, NEW.cz, NEW.id, (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END), (CASE WHEN NEW.y = 0 THEN (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END) ELSE 0 END))
    ON CONFLICT(cx, cz) DO UPDATE SET revision = excluded.revision, blocks = blocks + excluded.blocks, land = land + excluded.land;
END;

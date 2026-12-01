-- TypeWorld (D126): one shared building world. Points come from completed lessons (an upsert in the completion batch); every paid change
-- of the map is ONE insert into world_actions, whose BEFORE trigger checks every rule and whose AFTER trigger debits the wallet, changes
-- exactly one block and updates the counters. One statement is all or nothing, and D1 runs writes one at a time, so the races of the
-- spec (two tabs, two players on one cell, a foundation removed while a block is built above it, the 31st foreign destroy) are decided here.
-- Rollback: the tables are new and nothing else reads them; an older Worker ignores them (the award upsert is only in the new code).

-- one row: the activation boundary (fixed when this migration is applied, never reset by a deploy), moderation switches and the world figures
CREATE TABLE world_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  activation_at TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'open' CHECK (mode IN ('open', 'no_destroy', 'read_only')),
  foreign_destroy_limit INTEGER NOT NULL DEFAULT 30 CHECK (foreign_destroy_limit >= 0),
  revision INTEGER NOT NULL DEFAULT 0,
  land INTEGER NOT NULL DEFAULT 0 CHECK (land >= 0),
  blocks INTEGER NOT NULL DEFAULT 0 CHECK (blocks >= 0),
  typed INTEGER NOT NULL DEFAULT 0,
  builders INTEGER NOT NULL DEFAULT 0,
  built_total INTEGER NOT NULL DEFAULT 0,
  destroyed_total INTEGER NOT NULL DEFAULT 0
);
INSERT INTO world_meta(id, activation_at) VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- the points of an owner (guest or account; a guest's move to its account in the merge's final batch)
CREATE TABLE world_wallet (
  owner_id TEXT PRIMARY KEY,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  earned INTEGER NOT NULL DEFAULT 0 CHECK (earned >= 0),
  build_spent INTEGER NOT NULL DEFAULT 0,
  destroy_spent INTEGER NOT NULL DEFAULT 0,
  built INTEGER NOT NULL DEFAULT 0,
  destroyed INTEGER NOT NULL DEFAULT 0,
  -- 1 after the owner's first successful change: "Builders" counts it once, whatever undo does to `built` later
  acted INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
) WITHOUT ROWID;

-- the accounts whose edits are stopped by an operator (lessons and points are never stopped)
CREATE TABLE world_blocked (owner_id TEXT PRIMARY KEY, created_at TEXT NOT NULL) WITHOUT ROWID;

-- the blocks that stand now; id = the id of the build action (never reused). The ocean and empty cells have no rows.
CREATE TABLE world_blocks (
  id INTEGER PRIMARY KEY,
  x INTEGER NOT NULL,
  y INTEGER NOT NULL CHECK (y BETWEEN 0 AND 63),
  z INTEGER NOT NULL,
  cx INTEGER NOT NULL,
  cz INTEGER NOT NULL,
  type TEXT NOT NULL,
  rot INTEGER NOT NULL DEFAULT 0 CHECK (rot BETWEEN 0 AND 3),
  creator_id TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX world_blocks_cell ON world_blocks(x, z, y);
-- y: the check against floating blocks reads only the blocks above the ground of the chunks around a removal
CREATE INDEX world_blocks_chunk ON world_blocks(cx, cz, y);
-- an account deletion finds its blocks without scanning the map
CREATE INDEX world_blocks_creator ON world_blocks(creator_id) WHERE creator_id IS NOT NULL;

-- a chunk that was ever changed: the last action in it and its counts (an emptied chunk keeps its row, so a revision never goes back)
CREATE TABLE world_chunks (
  cx INTEGER NOT NULL,
  cz INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  -- no CHECK here: SQLite checks it on the inserted values before an upsert turns into its update (a destroy adds -1)
  blocks INTEGER NOT NULL DEFAULT 0,
  land INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (cx, cz)
) WITHOUT ROWID;
CREATE INDEX world_chunks_land ON world_chunks(land) WHERE land > 0;

-- every paid change, append-only: the idempotency record (owner + request id) and the audit (actor, cell, type before/after, price)
CREATE TABLE world_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT,
  request_id TEXT NOT NULL,
  -- undo (D127): the actor takes back their own build within seconds, refunded; block_id is the build
  kind TEXT NOT NULL CHECK (kind IN ('build', 'destroy', 'undo')),
  x INTEGER NOT NULL,
  y INTEGER NOT NULL CHECK (y BETWEEN 0 AND 63),
  z INTEGER NOT NULL,
  cx INTEGER NOT NULL,
  cz INTEGER NOT NULL,
  type TEXT NOT NULL,
  rot INTEGER NOT NULL CHECK (rot BETWEEN 0 AND 3),
  price INTEGER NOT NULL CHECK (price > 0),
  -- destroy/undo: the block removed, its creator and creation time (the "before"); build: NULL (the block id is this row's id)
  block_id INTEGER,
  block_creator TEXT,
  block_created_at TEXT,
  foreign_destroy INTEGER NOT NULL DEFAULT 0 CHECK (foreign_destroy IN (0, 1)),
  created_at TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  CHECK (x >= cx * 16 AND x < cx * 16 + 16 AND z >= cz * 16 AND z < cz * 16 + 16),
  CHECK ((kind = 'build') = (block_id IS NULL))
);
CREATE UNIQUE INDEX world_actions_request ON world_actions(owner_id, request_id);
CREATE INDEX world_actions_owner_time ON world_actions(owner_id, created_ms);
CREATE INDEX world_actions_foreign ON world_actions(owner_id, created_ms) WHERE foreign_destroy = 1;
CREATE INDEX world_actions_block_creator ON world_actions(block_creator) WHERE block_creator IS NOT NULL;

CREATE TRIGGER world_actions_no_delete BEFORE DELETE ON world_actions
BEGIN SELECT RAISE(ABORT, 'world_actions is append-only'); END;

-- an account deletion may forget the people (owner_id, block_creator -> NULL); nothing else ever changes
CREATE TRIGGER world_actions_fixed BEFORE UPDATE ON world_actions
WHEN NEW.id IS NOT OLD.id OR NEW.request_id IS NOT OLD.request_id OR NEW.kind IS NOT OLD.kind OR NEW.x IS NOT OLD.x OR NEW.y IS NOT OLD.y OR NEW.z IS NOT OLD.z
  OR NEW.type IS NOT OLD.type OR NEW.rot IS NOT OLD.rot OR NEW.price IS NOT OLD.price OR NEW.block_id IS NOT OLD.block_id OR NEW.foreign_destroy IS NOT OLD.foreign_destroy
  OR NEW.created_ms IS NOT OLD.created_ms OR NEW.created_at IS NOT OLD.created_at OR NEW.block_created_at IS NOT OLD.block_created_at
  OR (NEW.owner_id IS NOT OLD.owner_id AND NEW.owner_id IS NOT NULL) OR (NEW.block_creator IS NOT OLD.block_creator AND NEW.block_creator IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'world_actions only forgets its people'); END;

-- the rules (spec §3.3, §4, §5.3); the messages are the codes the Worker answers with
CREATE TRIGGER world_action_check BEFORE INSERT ON world_actions
BEGIN
  SELECT RAISE(ABORT, 'WORLD_READ_ONLY') WHERE (SELECT mode FROM world_meta WHERE id = 1) = 'read_only';
  SELECT RAISE(ABORT, 'WORLD_DESTROY_OFF') WHERE NEW.kind = 'destroy' AND (SELECT mode FROM world_meta WHERE id = 1) = 'no_destroy';
  SELECT RAISE(ABORT, 'WORLD_BLOCKED') WHERE EXISTS (SELECT 1 FROM world_blocked WHERE owner_id = NEW.owner_id);
  SELECT RAISE(ABORT, 'WORLD_RATE_LIMITED') WHERE (SELECT COUNT(*) FROM world_actions WHERE owner_id = NEW.owner_id AND created_ms > NEW.created_ms - 2000) >= 8;
  SELECT RAISE(ABORT, 'NOT_ENOUGH_POINTS') WHERE NEW.kind <> 'undo' AND COALESCE((SELECT balance FROM world_wallet WHERE owner_id = NEW.owner_id), 0) < NEW.price;
  -- build
  SELECT RAISE(ABORT, 'CELL_OCCUPIED') WHERE NEW.kind = 'build' AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y = NEW.y);
  SELECT RAISE(ABORT, 'FIRST_BLOCK_AT_CENTRE') WHERE NEW.kind = 'build' AND (SELECT land FROM world_meta WHERE id = 1) = 0 AND NOT (NEW.x = 0 AND NEW.y = 0 AND NEW.z = 0);
  SELECT RAISE(ABORT, 'NO_ADJACENT_LAND') WHERE NEW.kind = 'build' AND NEW.y = 0 AND (SELECT land FROM world_meta WHERE id = 1) > 0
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
  -- destroy: exactly the block that was shown (an old id never removes a newer block in the same cell)
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'destroy' AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE id = NEW.block_id AND x = NEW.x AND y = NEW.y AND z = NEW.z AND type = NEW.type AND rot = NEW.rot AND creator_id IS NEW.block_creator);
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'destroy' AND NEW.foreign_destroy <> (NEW.block_creator IS NOT NEW.owner_id);
  SELECT RAISE(ABORT, 'FOUNDATION_IN_USE') WHERE NEW.kind = 'destroy' AND NEW.y = 0 AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y > 0);
  -- undo: only the actor's own build of the last seconds, still standing as it was built, refunded at the price paid
  SELECT RAISE(ABORT, 'UNDO_EXPIRED') WHERE NEW.kind = 'undo'
    AND NOT EXISTS (SELECT 1 FROM world_actions a WHERE a.id = NEW.block_id AND a.kind = 'build' AND a.owner_id = NEW.owner_id AND a.price = NEW.price AND a.created_ms >= NEW.created_ms - 15000);
  SELECT RAISE(ABORT, 'STALE_TARGET') WHERE NEW.kind = 'undo' AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE id = NEW.block_id AND x = NEW.x AND y = NEW.y AND z = NEW.z AND type = NEW.type AND rot = NEW.rot AND creator_id IS NEW.owner_id);
  SELECT RAISE(ABORT, 'FOUNDATION_IN_USE') WHERE NEW.kind = 'undo' AND NEW.y = 0 AND EXISTS (SELECT 1 FROM world_blocks WHERE x = NEW.x AND z = NEW.z AND y > 0);
  SELECT RAISE(ABORT, 'DESTROY_LIMIT') WHERE NEW.foreign_destroy = 1
    AND (SELECT COUNT(*) FROM world_actions WHERE owner_id = NEW.owner_id AND foreign_destroy = 1 AND created_ms > NEW.created_ms - 86400000) >= (SELECT foreign_destroy_limit FROM world_meta WHERE id = 1);
END;

CREATE TRIGGER world_action_apply AFTER INSERT ON world_actions
BEGIN
  -- "Builders": an owner's first successful change (read before the wallet counts it)
  UPDATE world_meta SET
    revision = NEW.id,
    builders = builders + COALESCE((SELECT acted = 0 FROM world_wallet WHERE owner_id = NEW.owner_id), 0),
    land = land + (CASE WHEN NEW.y = 0 THEN (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END) ELSE 0 END),
    blocks = blocks + (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END),
    built_total = built_total + (CASE NEW.kind WHEN 'build' THEN 1 WHEN 'undo' THEN -1 ELSE 0 END),
    destroyed_total = destroyed_total + (NEW.kind = 'destroy')
  WHERE id = 1;
  UPDATE world_wallet SET
    balance = balance + (CASE NEW.kind WHEN 'undo' THEN NEW.price ELSE -NEW.price END),
    build_spent = build_spent + (CASE NEW.kind WHEN 'build' THEN NEW.price WHEN 'undo' THEN -NEW.price ELSE 0 END),
    destroy_spent = destroy_spent + (CASE NEW.kind WHEN 'destroy' THEN NEW.price ELSE 0 END),
    built = built + (CASE NEW.kind WHEN 'build' THEN 1 WHEN 'undo' THEN -1 ELSE 0 END),
    destroyed = destroyed + (NEW.kind = 'destroy'),
    acted = 1,
    updated_at = NEW.created_at
  WHERE owner_id = NEW.owner_id;
  INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at)
    SELECT NEW.id, NEW.x, NEW.y, NEW.z, NEW.cx, NEW.cz, NEW.type, NEW.rot, NEW.owner_id, NEW.created_at WHERE NEW.kind = 'build';
  DELETE FROM world_blocks WHERE NEW.kind IN ('destroy', 'undo') AND id = NEW.block_id;
  INSERT INTO world_chunks(cx, cz, revision, blocks, land)
    VALUES (NEW.cx, NEW.cz, NEW.id, (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END), (CASE WHEN NEW.y = 0 THEN (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END) ELSE 0 END))
    ON CONFLICT(cx, cz) DO UPDATE SET revision = excluded.revision, blocks = blocks + excluded.blocks, land = land + excluded.land;
END;

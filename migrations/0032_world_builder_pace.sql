-- Top "Builders" board: how fast a person places blocks. The wallet keeps, per owner, the time of the last build and the sum of the gaps between
-- consecutive builds that were at most 3 minutes apart (a longer gap is a pause, not building), with the number of such gaps; the pace is
-- gaps / active time. Admin builds are not counted. The columns are written by the world_action_apply trigger (one extra column set in the
-- wallet update that already runs), and backfilled here from the append-only world_actions.
-- Rollback: recreate world_action_apply from 0029_world_decor_slots.sql; DROP INDEX world_wallet_built; the columns may stay.

ALTER TABLE world_wallet ADD COLUMN last_build_ms INTEGER;
ALTER TABLE world_wallet ADD COLUMN active_ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE world_wallet ADD COLUMN gaps INTEGER NOT NULL DEFAULT 0;

UPDATE world_wallet SET
  last_build_ms = a.last_ms,
  active_ms = a.active,
  gaps = a.n
FROM (
  SELECT owner_id, MAX(created_ms) AS last_ms,
    COALESCE(SUM(CASE WHEN gap BETWEEN 0 AND 180000 THEN gap END), 0) AS active,
    COALESCE(SUM(gap BETWEEN 0 AND 180000), 0) AS n
  FROM (
    SELECT owner_id, created_ms, created_ms - LAG(created_ms) OVER (PARTITION BY owner_id ORDER BY created_ms, id) AS gap
    FROM world_actions WHERE kind = 'build' AND rule IS NOT 'admin' AND owner_id IS NOT NULL
  ) GROUP BY owner_id
) a WHERE world_wallet.owner_id = a.owner_id;

-- the Builders board walks this index in order and stops at its row limit
CREATE INDEX world_wallet_built ON world_wallet(built DESC, owner_id) WHERE built > 0;

DROP TRIGGER IF EXISTS world_action_apply;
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
  -- an admin change moves no points (D151); the pace counts a person's own builds only (every right-hand side reads the row as it was)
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
  WHERE owner_id = NEW.owner_id;
  INSERT INTO world_blocks(id, x, y, z, cx, cz, type, rot, creator_id, created_at, slot)
    SELECT NEW.id, NEW.x, NEW.y, NEW.z, NEW.cx, NEW.cz, NEW.type, NEW.rot, NEW.owner_id, NEW.created_at, NEW.slot WHERE NEW.kind = 'build';
  DELETE FROM world_blocks WHERE NEW.kind IN ('destroy', 'undo') AND id = NEW.block_id;
  INSERT INTO world_chunks(cx, cz, revision, blocks, land)
    VALUES (NEW.cx, NEW.cz, NEW.id, (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END), (CASE WHEN NEW.y = 0 THEN (CASE NEW.kind WHEN 'build' THEN 1 ELSE -1 END) ELSE 0 END))
    ON CONFLICT(cx, cz) DO UPDATE SET revision = excluded.revision, blocks = blocks + excluded.blocks, land = land + excluded.land;
END;

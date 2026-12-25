import { BLOCK_TYPES, blockType, CARE, chunkOf, inCommunityArea, isPassing, isWallDecor, wallBehind } from "@typeguru/core";
import { n, type Row } from "../routes/rows.js";
import type { Store } from "../store.js";
import { cellKey, DAY, SIDES } from "./worldCells.js";
import { activeIdeas } from "../worldCommunityIdeas.js";

/** D226: the daily look at guests' blocks: the loose ones of guests who never became an account go. */

/** guests' blocks one run looks at (at most 15 a guest) */
const GUEST_BLOCKS = 1500;
/** a block is looked at daily for two weeks after its first; what was kept so long is part of something and is not read again */
const GUEST_LOOKS_DAYS = 14;
const PASSING_TYPES = JSON.stringify(BLOCK_TYPES.filter((t) => isPassing(t.id, 1)).map((t) => t.id));

/**
 * The trigger's ceiling of foreign removals a day goes up to the most the rules can allow. Done by this Worker and not by the migration: until this
 * Worker runs, the old 15 is the only limit there is. Any other value an operator set is left alone.
 */
export async function raiseRemovalCeiling(s: Store): Promise<void> {
  await s.prepare("UPDATE world_meta SET foreign_destroy_limit = ?1 WHERE id = 1 AND foreign_destroy_limit = 15", CARE.builder.loose + CARE.builder.solid + CARE.bonusMax).run();
}

/**
 * Removes the loose blocks of guests that did not become an account within guestDays: walls, planks, paint and bumps of land (core
 * isPassing). Kept: everything worth keeping anywhere (roads, the shore, plants, furniture, rare pieces), and whatever is part of somebody's
 * building or holds something up, so no hole is left and nothing floats. The history keeps every removal.
 */
export async function sweepGuestBlocks(s: Store, now: Date): Promise<number> {
  const rows = (
    await s
      .prepare(
        `SELECT b.id, b.x, b.y, b.z, b.type, b.rot, b.creator_id, b.created_at FROM world_wallet w INDEXED BY world_wallet_built CROSS JOIN owners o ON o.id = w.owner_id CROSS JOIN world_blocks b ON b.creator_id = o.id
         WHERE w.built > 0 AND o.kind = 'guest' AND o.merged_into IS NULL AND b.y >= 1 AND b.created_at < ?1 AND b.created_at > ?3 AND b.type IN (SELECT value FROM json_each(?4))
           AND NOT EXISTS (SELECT 1 FROM merges m WHERE m.guest_id = o.id AND m.status <> 'done') LIMIT ?2`,
        new Date(now.getTime() - CARE.guestDays * DAY).toISOString(),
        GUEST_BLOCKS,
        new Date(now.getTime() - (CARE.guestDays + GUEST_LOOKS_DAYS) * DAY).toISOString(),
        PASSING_TYPES,
      )
      .all<Row>()
  ).results;
  if (!rows.length) return 0;
  const columns = new Map<string, [number, number]>();
  for (const r of rows) for (const [dx, dz] of [[0, 0], ...SIDES] as const) columns.set(`${n(r.x) + dx},${n(r.z) + dz}`, [n(r.x) + dx, n(r.z) + dz]);
  const [round, closed, ideas] = await Promise.all([
    s.prepare("SELECT id, x, y, z, type, rot, creator_id FROM world_blocks WHERE y >= 1 AND (x, z) IN (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?1))", JSON.stringify([...columns.values()])).all<Row>(),
    s
      .prepare(
        `SELECT b.id FROM world_blocks b WHERE b.id IN (SELECT value FROM json_each(?1)) AND (EXISTS (SELECT 1 FROM community_reserved r WHERE r.x = b.x AND r.z = b.z)
           OR EXISTS (SELECT 1 FROM community_builds c WHERE c.reserved_at IS NULL AND b.x BETWEEN c.x0 AND c.x1 AND b.z BETWEEN c.z0 AND c.z1)
           OR EXISTS (SELECT 1 FROM world_homes h WHERE h.plaque_y = b.y AND h.plaque_wx = b.x AND h.plaque_wz = b.z))`,
        JSON.stringify(rows.map((r) => n(r.id))),
      )
      .all<Row>(),
    activeIdeas(s),
  ]);
  const shut = new Set(closed.results.map((r) => n(r.id)));
  let going = new Map(rows.filter((r) => !shut.has(n(r.id)) && !ideas.some((i) => inCommunityArea(i.blueprint, i.origin, n(r.x), n(r.z)))).map((r) => [cellKey(n(r.x), n(r.y), n(r.z)), r]));
  const all = new Map<string, Row[]>();
  for (const r of round.results) all.set(cellKey(n(r.x), n(r.y), n(r.z)), [...(all.get(cellKey(n(r.x), n(r.y), n(r.z))) ?? []), r]);
  /** what stays in a cell when the blocks still in `going` go */
  const stays = (x: number, y: number, z: number): Row[] => (all.get(cellKey(x, y, z)) ?? []).filter((b) => n(going.get(cellKey(x, y, z))?.id) !== n(b.id));
  const keeps = (r: Row): boolean => {
    const [x, y, z] = [n(r.x), n(r.y), n(r.z)];
    if (stays(x, y + 1, z).length) return true;
    const land = blockType(String(r.type))!.terrain;
    // a wall or a beam on somebody's building is a piece of it; a lump of land there is not
    if (!land && stays(x, y - 1, z).length) return true;
    // the block under a lump of land may hang on it
    if (land && y >= 3 && stays(x, y - 1, z).length && !stays(x, y - 2, z).length) return true;
    return SIDES.some(([dx, dz]) =>
      stays(x + dx, y, z + dz).some((b) => {
        if (isWallDecor(String(b.type))) {
          const [bx, bz] = wallBehind(n(b.rot));
          return bx === -dx && bz === -dz;
        }
        // beside it: part of the same building; for a lump of land only what would hang in the air without it counts
        return !land || (y >= 2 && !stays(x + dx, y - 1, z + dz).length);
      }),
    );
  };
  // keeping one block can keep its neighbour, so until nothing more is kept
  for (let size = -1; size !== going.size; ) {
    size = going.size;
    for (const [key, r] of [...going]) if (keeps(r)) going.delete(key);
  }
  const doomed = [...going.values()].sort((a, b) => n(b.y) - n(a.y));
  if (!doomed.length) return 0;
  const list = doomed.map((r) => [n(r.id), n(r.x), n(r.y), n(r.z), chunkOf(n(r.x)), chunkOf(n(r.z)), String(r.type), n(r.rot), Math.max(1, blockType(String(r.type))!.cost), r.creator_id, r.created_at]);
  const tag = `guest-${crypto.randomUUID().slice(0, 12)}-`;
  await s
    .prepare(
      `INSERT INTO world_actions(owner_id, request_id, kind, x, y, z, cx, cz, type, rot, price, block_id, block_creator, block_created_at, foreign_destroy, created_at, created_ms, community)
       SELECT NULL, ?2 || json_extract(j.value, '$[0]'), 'destroy', json_extract(j.value, '$[1]'), json_extract(j.value, '$[2]'), json_extract(j.value, '$[3]'), json_extract(j.value, '$[4]'), json_extract(j.value, '$[5]'),
         json_extract(j.value, '$[6]'), json_extract(j.value, '$[7]'), json_extract(j.value, '$[8]'), json_extract(j.value, '$[0]'), json_extract(j.value, '$[9]'), json_extract(j.value, '$[10]'), 0, ?3, ?4, 1
       FROM json_each(?1) j WHERE EXISTS (SELECT 1 FROM world_blocks b WHERE b.id = json_extract(j.value, '$[0]') AND b.creator_id = json_extract(j.value, '$[9]'))
         AND NOT EXISTS (SELECT 1 FROM world_blocks u WHERE u.x = json_extract(j.value, '$[1]') AND u.z = json_extract(j.value, '$[3]') AND u.y = json_extract(j.value, '$[2]') + 1
           AND u.id NOT IN (SELECT json_extract(value, '$[0]') FROM json_each(?1)))
       ORDER BY j.key`,
      JSON.stringify(list), tag, now.toISOString(), now.getTime(),
    )
    .run();
  const still = new Set((await s.prepare("SELECT id FROM world_blocks WHERE id IN (SELECT value FROM json_each(?1))", JSON.stringify(doomed.map((r) => n(r.id)))).all<Row>()).results.map((r) => n(r.id)));
  return doomed.filter((r) => !still.has(n(r.id))).length;
}

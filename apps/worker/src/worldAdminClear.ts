import type { WorldClearBlocksResult } from "@typeguru/contracts";
import { blockType, chunkOf, isWallDecor, wallBehind } from "@typeguru/core";
import type { Store } from "./store.js";
import { bumpAround } from "./worldCommunityIdeas.js";

/** blocks one step removes (one INSERT ... SELECT over a JSON list, so the page repeats the call until nothing is left) */
const STEP = 500;
const n = (v: unknown): number => Number(v ?? 0);

/**
 * D209: an administrator removes the blocks a person (an account or a guest) placed, on an explicit confirmation of the page. The removal is
 * the ordinary change of the world: one append-only `destroy` action per block (the administrator is the actor, the person is the block's
 * creator), so the change feed shows it to every page and the history keeps it. Nothing is restored: a build never replaces anything (a
 * cell is free or the build is refused), so there is nothing "from before" under a block to bring back; what the person removed of others
 * stays in the history (world_actions) for the administrator to put back by hand.
 *
 * The actions carry community = 1, as the monuments' queue does: the trigger's per-person limits (8 changes in 2 s, the daily limit of
 * foreign removals) are for a person's hand, and a bulk removal would break them at the ninth block. What the trigger would check
 * for a hand removal is done here: the block is read now and removed by its id only while its creator is still the person; a block that
 * something of somebody else stands on (or hangs on, as wall decor does) is kept, and so is the block under a kept one, so nothing is
 * left floating. Two things the skipped trigger would also have refused are kept by hand: a block in a reserved or active monument zone (the
 * monument's machines could not rebuild the hole) and a home's fixtures (the tree's ground block and the plaque's wall). A foreign block
 * at level 2 or higher beside a block (not only above it) also keeps it: it may be held up sideways, and which blocks really would float
 * is the rule of a hand removal, too costly to run for each block of a bulk step, so the safe side is taken.
 * The blocks go from the highest down in steps; `after` is where the last step ended, so blocks that were kept are passed over, not read again.
 */
export async function clearBlocksOf(s: Store, admin: string, person: string, now: Date, countOnly: boolean, after?: { y: number; id: number }): Promise<WorldClearBlocksResult> {
  const [total, listed] = await s.batch([
    s.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE creator_id = ?1", person),
    s.prepare("SELECT id, x, y, z, type, rot, created_at FROM world_blocks WHERE creator_id = ?1 AND ?2 = 0 AND (y < ?4 OR (y = ?4 AND id < ?5)) ORDER BY y DESC, id DESC LIMIT ?3", person, countOnly ? 1 : 0, STEP, after?.y ?? 1_000_000, after?.id ?? 0),
  ]);
  const blocks = n(total!.results[0]?.c);
  const rows = listed!.results;
  if (!rows.length) return { blocks, removed: 0, kept: 0, next: null };

  // what stands round these blocks and is not the person's: in the columns of the blocks and the four columns beside them
  const columns = new Map<string, [number, number]>();
  for (const r of rows)
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) columns.set(`${n(r.x) + dx},${n(r.z) + dz}`, [n(r.x) + dx, n(r.z) + dz]);
  const others = (
    await s
      .prepare(
        `SELECT x, y, z, type, rot FROM world_blocks WHERE (x, z) IN (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?1))`,
        JSON.stringify([...columns.values()]),
      )
      .all<Record<string, unknown>>()
  ).results;
  // what stands here and is not one of this step's own blocks: other people's, and the person's own kept in an earlier step
  const page = new Set(rows.map((r) => `${n(r.x)},${n(r.y)},${n(r.z)}`));
  const around = others.filter((o) => !page.has(`${n(o.x)},${n(o.y)},${n(o.z)}`));
  const standing = new Set(around.map((o) => `${n(o.x)},${n(o.y)},${n(o.z)}`));
  const foreign = around.filter((o) => n(o.y) >= 2);
  // blocks the trigger would have kept out of a removal
  const pinned = new Set(
    (
      await s
        .prepare(
          `SELECT b.id FROM world_blocks b WHERE b.id IN (SELECT value FROM json_each(?1)) AND (
             EXISTS (SELECT 1 FROM community_reserved r WHERE r.x = b.x AND r.z = b.z)
             OR EXISTS (SELECT 1 FROM community_builds cb WHERE cb.reserved_at IS NULL AND b.x BETWEEN cb.x0 AND cb.x1 AND b.z BETWEEN cb.z0 AND cb.z1)
             OR EXISTS (SELECT 1 FROM world_homes h WHERE h.status = 'completed' AND h.tree_x IS NOT NULL
                AND ((b.x = h.tree_x AND b.z = h.tree_z AND b.y = 0) OR (b.y = h.plaque_y AND b.x = h.plaque_wx AND b.z = h.plaque_wz))))`,
          JSON.stringify(rows.map((r) => n(r.id))),
        )
        .all<Record<string, unknown>>()
    ).results.map((r) => n(r.id)),
  );
  // wall decor of somebody else hangs on the block it stands behind
  const hung = new Set<string>();
  for (const o of around) {
    if (!isWallDecor(String(o.type))) continue;
    const [bx, bz] = wallBehind(n(o.rot));
    hung.add(`${n(o.x) + bx},${n(o.y)},${n(o.z) + bz}`);
  }
  const keptCells = new Set<string>();
  const columnKept = new Set<string>();
  const doomed: Array<Record<string, unknown>> = [];
  // the highest first: a block is kept when something of somebody else (or a block kept before) stands on it or hangs on it
  for (const r of rows) {
    const x = n(r.x);
    const y = n(r.y);
    const z = n(r.z);
    const above = `${x},${y + 1},${z}`;
    const underKept = y === 0 && (columnKept.has(`${x},${z}`) || around.some((o) => n(o.x) === x && n(o.z) === z && n(o.y) > 0));
    const beside = foreign.some((o) => Math.abs(n(o.x) - x) + Math.abs(n(o.z) - z) + Math.abs(n(o.y) - y) === 1);
    if (standing.has(above) || keptCells.has(above) || hung.has(`${x},${y},${z}`) || underKept || beside || pinned.has(n(r.id))) {
      keptCells.add(`${x},${y},${z}`);
      columnKept.add(`${x},${z}`);
    } else doomed.push(r);
  }
  if (doomed.length) {
    const list = doomed.map((r) => [n(r.id), n(r.x), n(r.y), n(r.z), chunkOf(n(r.x)), chunkOf(n(r.z)), String(r.type), n(r.rot), Math.max(1, blockType(String(r.type))?.cost ?? 1), r.created_at ?? null]);
    const tag = `clear-${now.getTime()}-${crypto.randomUUID().slice(0, 8)}`;
    await s
      .prepare(
        `INSERT INTO world_actions(owner_id, request_id, kind, x, y, z, cx, cz, type, rot, price, block_id, block_creator, block_created_at, foreign_destroy, created_at, created_ms, community)
         SELECT ?1, ?2 || '-' || json_extract(j.value, '$[0]'), 'destroy', json_extract(j.value, '$[1]'), json_extract(j.value, '$[2]'), json_extract(j.value, '$[3]'),
           json_extract(j.value, '$[4]'), json_extract(j.value, '$[5]'), json_extract(j.value, '$[6]'), json_extract(j.value, '$[7]'), json_extract(j.value, '$[8]'),
           json_extract(j.value, '$[0]'), ?3, json_extract(j.value, '$[9]'), 0, ?4, ?5, 1
         FROM json_each(?6) j
         WHERE EXISTS (SELECT 1 FROM world_blocks b WHERE b.id = json_extract(j.value, '$[0]') AND b.creator_id = ?3)
         ORDER BY j.key`,
        admin,
        tag,
        person,
        now.toISOString(),
        now.getTime(),
        JSON.stringify(list),
      )
      .run();
    // a blueprint's progress follows the blocks that stand: only those the guarded insert really removed count (one it skipped still stands)
    const stillThere = new Set((await s.prepare("SELECT id FROM world_blocks WHERE id IN (SELECT value FROM json_each(?1))", JSON.stringify(doomed.map((r) => n(r.id)))).all<Record<string, unknown>>()).results.map((r) => n(r.id)));
    await bumpAround(s, doomed.filter((r) => !stillThere.has(n(r.id))).map((r) => ({ x: n(r.x), y: n(r.y), z: n(r.z), type: String(r.type), rot: n(r.rot), delta: -1 as const })), now.toISOString());
  }
  const last = rows[rows.length - 1]!;
  return { blocks: Math.max(0, blocks - doomed.length), removed: doomed.length, kept: rows.length - doomed.length, next: rows.length === STEP ? { y: n(last.y), id: n(last.id) } : null };
}

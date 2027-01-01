import type { Hono } from "hono";
import { WorldClearBlocksRequestSchema, type WorldClearBlocksResult } from "@typeguru/contracts";
import { blockType, chunkOf, isWallDecor, wallBehind } from "@typeguru/core";
import { isAdmin } from "./admin.js";
import { ApiError } from "./errors.js";
import { n, type Row } from "./routes/rows.js";
import type { Store } from "./store.js";
import type { AppEnv, Deps } from "./types.js";
import { bumpAround } from "./worldCommunityIdeas.js";
import { administrator, smallBody } from "./world/worldRequest.js";

/** blocks one step removes (one INSERT ... SELECT over a JSON list, so the page repeats the call until nothing is left) */
const STEP = 500;
/** how many more of the person's blocks at the level where a step ends are looked at (not removed): blocks of one level may hold each other */
const LEVEL_REST = 5000;

const FACES = [[0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]] as const;
const cellOf = (r: Row): string => `${n(r.x)},${n(r.y)},${n(r.z)}`;
const columnsAround = (x: number, z: number): Array<[number, number]> => ([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dz]) => [x + dx, z + dz]);
/** how far a piece hanging on the looked-at blocks is followed out of their columns; beyond it counts as holding, as in `wouldFloat` */
const REACH_ROUNDS = 24;
const REACH_BLOCKS = 20_000;

/** the cells reached by face contact from `from`, with the cell each was reached from (null for a start), in the order reached */
function spread(cells: ReadonlyMap<string, Row>, from: readonly string[], pass: (key: string) => boolean): Map<string, string | null> {
  const seen = new Map<string, string | null>(from.map((k) => [k, null]));
  const queue = [...from];
  for (let head = 0; head < queue.length; head++) {
    const key = queue[head]!;
    const r = cells.get(key)!;
    for (const [dx, dy, dz] of FACES) {
      const next = `${n(r.x) + dx},${n(r.y) + dy},${n(r.z) + dz}`;
      if (seen.has(next) || !cells.has(next) || !pass(next)) continue;
      seen.set(next, key);
      queue.push(next);
    }
  }
  return seen;
}

/** a block holds to the ground at level 1 or lower, or beside a column that was not read (what stands there is not known) */
const onGround = (r: Row, read: ReadonlySet<string>): boolean => n(r.y) <= 1 || columnsAround(n(r.x), n(r.z)).some(([x, z]) => !read.has(`${x},${z}`));

/**
 * D129 for the bulk removal: a block that stays must stay connected to the ground through blocks that stay. Of the looked-at blocks that would
 * go, those on the shortest way to the ground of each piece left in the air are named (their cells).
 */
function holdingUp(cells: ReadonlyMap<string, Row>, read: ReadonlySet<string>, going: ReadonlySet<string>): Set<string> {
  const grounds = [...cells.keys()].filter((k) => onGround(cells.get(k)!, read));
  const before = spread(cells, grounds, () => true);
  const after = spread(cells, grounds.filter((k) => !going.has(k)), (k) => !going.has(k));
  const lost = new Set([...before.keys()].filter((k) => !going.has(k) && !after.has(k)));
  const held = new Set<string>();
  if (!lost.size) return held;
  // from the ground that stays back through what would go: the first cell of a lost piece reached is its nearest one
  const way = spread(cells, [...after.keys()], (k) => before.has(k));
  const done = new Set<string>();
  for (const key of way.keys()) {
    if (!lost.has(key) || done.has(key)) continue;
    for (const k of spread(cells, [key], (k) => lost.has(k)).keys()) done.add(k);
    for (let step = way.get(key); step; step = way.get(step)) if (going.has(step)) held.add(step);
  }
  return held;
}

/**
 * which of the blocks looked at stay: something that is not going stands on them, hangs on them or leans on them, or they are pinned. Blocks are
 * told apart by their ids: one cell may hold several wall decors (migration 0029), and it goes only if all of them go.
 */
function keptOf(looked: Row[], others: Row[], pinned: ReadonlySet<number>, read: ReadonlySet<string>): Set<number> {
  // what stands here and is not one of the blocks looked at: other people's, and the person's own kept in an earlier step or lower down
  const page = new Set(looked.map((r) => n(r.id)));
  const around = others.filter((o) => !page.has(n(o.id)));
  const standing = new Set(around.map((o) => `${n(o.x)},${n(o.y)},${n(o.z)}`));
  // of these, the ones at level 2 or higher with nothing under them: they may hang sideways on a block at their level
  const hanging = new Set(around.filter((o) => n(o.y) >= 2 && !standing.has(`${n(o.x)},${n(o.y) - 1},${n(o.z)}`)).map((o) => `${n(o.x)},${n(o.y)},${n(o.z)}`));
  const occupied = new Set(around.filter((o) => n(o.y) > 0).map((o) => `${n(o.x)},${n(o.z)}`));
  // wall decor of somebody else hangs on the block it stands behind
  const hung = new Set<string>();
  for (const o of around) {
    if (!isWallDecor(String(o.type))) continue;
    const [bx, bz] = wallBehind(n(o.rot));
    hung.add(`${n(o.x) + bx},${n(o.y)},${n(o.z) + bz}`);
  }
  // what keeps a block whatever else this step keeps: something of somebody else stands on it, hangs on it or leans on it, or it is pinned
  const held = new Set(
    looked
      .filter((r) => {
        const x = n(r.x);
        const y = n(r.y);
        const z = n(r.z);
        const underOthers = y === 0 && occupied.has(`${x},${z}`);
        // a block of somebody else at the same level beside this one may hang on it sideways, but only when nothing stands under it; the block
        // under this one never depends on it (what stands on top is `above`)
        const beside = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([dx, dz]) => hanging.has(`${x + dx},${y},${z + dz}`));
        return standing.has(`${x},${y + 1},${z}`) || hung.has(`${x},${y},${z}`) || underOthers || beside || pinned.has(n(r.id));
      })
      .map((r) => n(r.id)),
  );
  const keptIds = new Set<number>();
  const keptCells = new Set<string>();
  const columnKept = new Set<string>();
  // a kept block of this step at level 2 or higher with nothing under it may hang sideways on a neighbour at its level, as somebody else's
  // may: that neighbour stays too, or the kept block would be left floating
  const keptBeside = (x: number, y: number, z: number): boolean =>
    y >= 2 &&
    ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(
      ([dx, dz]) => keptCells.has(`${x + dx},${y},${z + dz}`) && !standing.has(`${x + dx},${y - 1},${z + dz}`) && !keptCells.has(`${x + dx},${y - 1},${z + dz}`),
    );
  const cells = new Map([...around, ...looked].map((r) => [cellOf(r), r]));
  const keep = (r: Row): void => {
    const [x, y, z] = [n(r.x), n(r.y), n(r.z)];
    keptIds.add(n(r.id));
    keptCells.add(`${x},${y},${z}`);
    columnKept.add(`${x},${z}`);
  };
  // the highest first: a block is kept when something of somebody else (or a block kept before) stands on it, hangs on it or leans on it.
  // Keeping one block can keep a neighbour already passed (a beam held at its far end), so the passes repeat until nothing more is kept
  for (let more = true; more; ) {
    more = false;
    for (const r of looked) {
      const id = n(r.id);
      if (keptIds.has(id)) continue;
      const x = n(r.x);
      const y = n(r.y);
      const z = n(r.z);
      const underKept = y === 0 && columnKept.has(`${x},${z}`);
      if (held.has(id) || keptCells.has(`${x},${y + 1},${z}`) || underKept || keptBeside(x, y, z)) {
        keep(r);
        more = true;
      }
    }
    // what stays must not be left in the air (a piece that leans on a kept or removed block and hangs further out)
    if (!more) {
      const going = new Set(looked.filter((r) => !keptIds.has(n(r.id))).map(cellOf));
      for (const r of [...around, ...looked.filter((b) => keptIds.has(n(b.id)))]) going.delete(cellOf(r));
      const holding = holdingUp(cells, read, going);
      for (const r of looked) if (holding.has(cellOf(r))) keep(r);
      more = holding.size > 0;
    }
  }
  return keptIds;
}

/**
 * What stands round the looked-at blocks: the columns of the blocks and the four beside them, then further columns as long as a piece that is
 * not on the ground without them reaches out of those read.
 */
async function standingRound(s: Store, looked: Row[]): Promise<{ others: Row[]; read: Set<string> }> {
  const read = new Set<string>();
  const others: Row[] = [];
  const removable = new Set(looked.map((r) => n(r.id)));
  // what would stay standing, by cell: `grounded` reaches the ground, `floating` not yet. Each round searches on from the newly read cells only
  const cells = new Map<string, Row>();
  const grounded = new Set<string>();
  const floating = new Set<string>();
  let wanted = new Map(looked.flatMap((r) => columnsAround(n(r.x), n(r.z))).map((c) => [c.join(), c]));
  for (let round = 0; wanted.size; round++) {
    const rows = (
      await s
        .prepare(
          `SELECT id, x, y, z, type, rot FROM world_blocks WHERE (x, z) IN (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?1))`,
          JSON.stringify([...wanted.values()]),
        )
        .all<Row>()
    ).results;
    for (const key of wanted.keys()) read.add(key);
    for (const r of rows) others.push(r);
    wanted = new Map();
    if (round >= REACH_ROUNDS || others.length >= REACH_BLOCKS) break;
    const fresh: string[] = [];
    for (const r of rows) {
      if (removable.has(n(r.id))) continue;
      const key = cellOf(r);
      if (!cells.has(key)) fresh.push(key);
      cells.set(key, r);
    }
    const starts = fresh.filter((key) => {
      const r = cells.get(key)!;
      return n(r.y) <= 1 || FACES.some(([dx, dy, dz]) => grounded.has(`${n(r.x) + dx},${n(r.y) + dy},${n(r.z) + dz}`));
    });
    for (const key of fresh) floating.add(key);
    for (const key of spread(cells, starts, (k) => !grounded.has(k)).keys()) {
      grounded.add(key);
      floating.delete(key);
    }
    for (const key of floating) {
      const r = cells.get(key)!;
      for (const c of columnsAround(n(r.x), n(r.z))) if (!read.has(c.join())) wanted.set(c.join(), c);
    }
  }
  return { others, read };
}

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
 * at level 2 or higher at the same level beside a block, with nothing under it, also keeps it: it may be held up sideways. The block under
 * one never keeps it (a guest's block put on top of somebody's building goes).
 * What is kept is decided for whole levels: a step that ends inside a level looks at the rest of it too, else the two halves of an overhang
 * would keep each other. The blocks go from the highest down in steps; `after` is where the last step ended, so blocks that were kept are passed over, not read again.
 */
async function clearBlocksOf(s: Store, admin: string, person: string, now: Date, countOnly: boolean, after?: { y: number; id: number }): Promise<WorldClearBlocksResult> {
  const [total, listed] = await s.batch([
    s.prepare("SELECT COUNT(*) AS c FROM world_blocks WHERE creator_id = ?1", person),
    s.prepare("SELECT id, x, y, z, type, rot, created_at FROM world_blocks WHERE creator_id = ?1 AND ?2 = 0 AND (y < ?4 OR (y = ?4 AND id < ?5)) ORDER BY y DESC, id DESC LIMIT ?3", person, countOnly ? 1 : 0, STEP, after?.y ?? 1_000_000, after?.id ?? 0),
  ]);
  const blocks = n(total!.results[0]?.c);
  const rows = listed!.results;
  if (!rows.length) return { blocks, removed: 0, kept: 0, next: null };
  const end = rows[rows.length - 1]!;
  const rest =
    rows.length === STEP && n(end.y) >= 2
      ? (await s.prepare("SELECT id, x, y, z, type, rot FROM world_blocks WHERE creator_id = ?1 AND y = ?2 AND id < ?3 ORDER BY id DESC LIMIT ?4", person, n(end.y), n(end.id), LEVEL_REST).all<Row>()).results
      : [];
  const looked = [...rows, ...rest];

  const { others, read } = await standingRound(s, looked);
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
          JSON.stringify(looked.map((r) => n(r.id))),
        )
        .all<Row>()
    ).results.map((r) => n(r.id)),
  );
  const keptIds = keptOf(looked, others, pinned, read);
  const doomed = rows.filter((r) => !keptIds.has(n(r.id)));
  let removed = 0;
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
    const stillThere = new Set((await s.prepare("SELECT id FROM world_blocks WHERE id IN (SELECT value FROM json_each(?1))", JSON.stringify(doomed.map((r) => n(r.id)))).all<Row>()).results.map((r) => n(r.id)));
    const gone = doomed.filter((r) => !stillThere.has(n(r.id)));
    removed = gone.length;
    await bumpAround(s, gone.map((r) => ({ x: n(r.x), y: n(r.y), z: n(r.z), type: String(r.type), rot: n(r.rot), delta: -1 as const })), now.toISOString());
  }
  // the figures count what really went (a block the guarded insert skipped, its creator changed meanwhile, still stands)
  return { blocks: Math.max(0, blocks - removed), removed, kept: rows.length - removed, next: rows.length === STEP ? { y: n(end.y), id: n(end.id) } : null };
}

export function clearBlocksRoute(app: Hono<AppEnv>, deps: Deps): void {
  // D209: removes every block a person placed (a count only with `count`), only on an administrator's explicit request
  app.post("/api/v1/world/admin/clear-blocks", async (c) => {
    const me = await administrator(c);
    const body = await smallBody(c, WorldClearBlocksRequestSchema);
    if (body.userId === me) throw new ApiError(403, "FORBIDDEN", "An administrator cannot clear their own blocks here");
    const s = c.get("store");
    if (await isAdmin(s, body.userId)) throw new ApiError(403, "FORBIDDEN", "An administrator's blocks are not cleared here");
    return c.json(await clearBlocksOf(s, me, body.userId, deps.now(), body.count === true, body.after));
  });
}

import type { Hono } from "hono";
import type { CommunityLand, CommunityStatus } from "@typeguru/contracts";
import { blockType, chunkOf, columnsOf, communityBuilding, runsOf, type Runs, type SharedBuilding } from "@typeguru/core";
// the monuments' data stays out of the web bundle: a subpath of its own
import { KEPT_BUILDS, WONDER_PARTS, monument, monumentCells, monumentFootprint, monumentOpening, monumentPrice, monumentTypeAt, MONUMENTS, type Monument } from "@typeguru/core/community";
import { readBatch } from "./owner.js";
import { n, type Row } from "./routes/rows.js";
import { gameBannerStatement } from "./siteSwitches.js";
import type { Store } from "./store.js";
import { ideasOf } from "./worldCommunityIdeas.js";
import type { AppEnv } from "./types.js";
import { SHARED_AUTHOR } from "./worldSigns.js";

/**
 * Shared monuments (TG_012, D168). A completed lesson adds its characters to a queue in its completion batch; a Cron Trigger every minute
 * turns the queue into blocks of the current monument, in the order of its cell list, each signed by the typist whose characters paid for
 * it (guests: no name). One run is one transaction guarded by community_builds.run, so overlapping runs never place a block twice.
 */

/** a run takes at most this many queued lessons and places at most this many blocks (the rest waits for the next minute) */
const COMMUNITY_LIMITS = { lessonsPerRun: 400, blocksPerRun: 1500 } as const;

/** the practice page counts a lesson's characters itself: how many of the coming blocks it gets to know beyond those already paid for */
const NEXT_TYPES = 6;

/** columns per statement when a design's columns are reserved */
const RESERVE_CHUNK = 2000;

/** the lesson's characters for the queue, in its completion batch; nothing while no monument is being built or before the world opened */
export function communityQueueStatements(s: Store, owner: string, chars: number, nowIso: string): D1PreparedStatement[] {
  if (!Number.isInteger(chars) || chars <= 0) return [];
  return [
    s.prepare(
      `INSERT INTO community_queue(owner_id, chars, created_at) SELECT ?1, ?2, ?3
       WHERE EXISTS (SELECT 1 FROM world_meta WHERE id = 1 AND community IS NOT NULL AND ?3 >= activation_at)`,
      owner,
      chars,
      nowIso,
    ),
  ];
}

/** the guest's queued characters and shares go with it to the account (the merge's final batch, guarded like the rest of it) */
export function communityMergeStatements(s: Store, guestId: string, userId: string, doneGuard: string): D1PreparedStatement[] {
  return [
    haltRun(s),
    s.prepare(`UPDATE community_queue SET owner_id = ?2 WHERE owner_id = ?1 AND ${doneGuard}`, guestId, userId),
    s.prepare(
      `INSERT INTO community_shares(slug, owner_id, chars, blocks, carry, last_x, last_y, last_z) SELECT slug, ?2, chars, blocks, carry, last_x, last_y, last_z FROM community_shares WHERE owner_id = ?1 AND ${doneGuard}
       ON CONFLICT(slug, owner_id) DO UPDATE SET chars = chars + excluded.chars, blocks = blocks + excluded.blocks, carry = carry + excluded.carry,
         last_x = COALESCE(last_x, excluded.last_x), last_y = COALESCE(last_y, excluded.last_y), last_z = COALESCE(last_z, excluded.last_z)`,
      guestId,
      userId,
    ),
    s.prepare(`DELETE FROM community_shares WHERE owner_id = ?1 AND ${doneGuard}`, guestId),
  ];
}

/**
 * Moves the run counter of the monument being built: a queue run that read owners, shares or queue rows before this batch then fails at its
 * guard and changes nothing (the next minute reads again). In every batch that moves or removes an owner's queue rows or shares, so a run
 * never signs a block with a deleted account, never writes a share under a merged guest, and never deletes a queue row it did not read.
 */
const haltRun = (s: Store): D1PreparedStatement => s.prepare("UPDATE community_builds SET run = run + 1 WHERE started_at IS NOT NULL AND finished_at IS NULL");

/** account deletion: the queue and the shares of the owner go (the blocks stay, without a name, like other blocks) */
export function communityForgetStatements(s: Store, owner: string): D1PreparedStatement[] {
  return [haltRun(s), s.prepare("DELETE FROM community_queue WHERE owner_id = ?1", owner), s.prepare("DELETE FROM community_shares WHERE owner_id = ?1", owner)];
}

/**
 * D188: a finished monument keeps only its structure: the columns where it has a block above the ground stay reserved (nobody builds,
 * destroys or undoes there), and the land around it opens, so people may build on it and take it away. Run in the finishing batch.
 */
function openingStatements(s: Store, slug: string): D1PreparedStatement[] {
  const columns = monumentOpening(slug);
  const out: D1PreparedStatement[] = [];
  for (let i = 0; i < columns.length; i += RESERVE_CHUNK)
    out.push(
      s.prepare(
        "DELETE FROM community_reserved WHERE slug = ?1 AND (x, z) IN (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?2))",
        slug,
        JSON.stringify(columns.slice(i, i + RESERVE_CHUNK)),
      ),
    );
  return out;
}

/** D261: the last block of a wonder is its name board; its official name goes on it in the finishing batch, after the block itself */
function nameStatement(s: Store, board: NonNullable<Monument["board"]>, iso: string): D1PreparedStatement {
  return s.prepare(
    `INSERT INTO world_sign_texts(block_id, text, author_id, created_at, updated_at) SELECT id, ?4, ?5, ?6, ?6 FROM world_blocks WHERE x = ?1 AND y = ?2 AND z = ?3 AND type = 'name_board'
     ON CONFLICT(block_id) DO UPDATE SET text = excluded.text, author_id = excluded.author_id, updated_at = excluded.updated_at`,
    board.x,
    board.y,
    board.z,
    board.name,
    SHARED_AUTHOR,
    iso,
  );
}

interface CommunityRun {
  reserved?: string[];
  started?: string;
  placed: number;
  lessons: number;
  finished?: string;
}

/** every approved design reserves the columns it stands on, and only those (the rest of its rectangle opens): all in the first run. Returns their slugs. */
async function reserveDesigns(s: Store, rows: Row[], ready: (slug: string) => boolean, now: Date): Promise<string[]> {
  const reserved: string[] = [];
  for (const unreserved of rows.filter((r) => r.reserved_at == null && r.finished_at == null && ready(String(r.slug)) && monumentCells(String(r.slug)).length > 0)) {
    const slug = String(unreserved.slug);
    const columns = monumentFootprint(slug);
    const reserve: D1PreparedStatement[] = [];
    for (let i = 0; i < columns.length; i += RESERVE_CHUNK)
      reserve.push(
        s.prepare(
          "INSERT INTO community_reserved(x, z, slug) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), ?1 FROM json_each(?2) WHERE 1 ON CONFLICT(x, z) DO NOTHING",
          slug,
          JSON.stringify(columns.slice(i, i + RESERVE_CHUNK)),
        ),
      );
    reserve.push(s.prepare("UPDATE community_builds SET reserved_at = ?2 WHERE slug = ?1 AND reserved_at IS NULL", slug, now.toISOString()));
    await s.batch(reserve);
    unreserved.reserved_at = now.toISOString();
    reserved.push(slug);
  }
  return reserved;
}

/** starts the next monument of the campaign, when its design is approved and reserved; null when nothing can start */
async function startNext(s: Store, rows: Row[], ready: (slug: string) => boolean, now: Date): Promise<Row | null> {
  const next = rows.find((r) => r.started_at == null);
  const def = next ? monument(String(next.slug)) : undefined;
  if (!next) {
    // the campaign is over: lessons no longer queue; the few queued just before the last block are dropped
    await s.prepare("DELETE FROM community_queue").run();
    return null;
  }
  if (!def || !ready(def.slug) || next.reserved_at == null) return null;
  const total = monumentCells(def.slug).length;
  if (total === 0) return null;
  const price = monumentPrice(def, total);
  const iso = now.toISOString();
  await s.batch([
    s.prepare("UPDATE community_builds SET run = ?2 WHERE slug = ?1", def.slug, n(next.run) + 1),
    s.prepare("UPDATE community_builds SET total = ?2, price = ?3, started_at = ?4 WHERE slug = ?1 AND started_at IS NULL", def.slug, total, price, iso),
    s.prepare("UPDATE world_meta SET community = ?1 WHERE id = 1", def.slug),
  ]);
  return { ...next, total, price, placed: 0, run: n(next.run) + 1, started_at: iso };
}

/** what the queued lessons pay for: the characters and blocks of each typist and the blocks in their order; `carry` is moved on to the new remainders */
function spendQueue(queue: Row[], carry: Map<string, number>, price: number, placed: number, total: number) {
  const given = new Map<string, { chars: number; blocks: number; last?: number }>();
  const blocks: Array<{ owner: string; seq: number }> = [];
  let lastId = 0;
  let lessons = 0;
  for (const q of queue) {
    // a lesson is taken whole or not at all; the run stops before one that would go past its block limit
    const owner = String(q.owner_id);
    // the monument is complete: the rest of the queue waits for the next one
    if (total - placed - blocks.length <= 0) break;
    const avail = (carry.get(owner) ?? 0) + n(q.chars);
    const count = Math.min(Math.floor(avail / price), total - placed - blocks.length);
    if (blocks.length + count > COMMUNITY_LIMITS.blocksPerRun && blocks.length > 0) break;
    for (let i = 0; i < count; i++) blocks.push({ owner, seq: placed + blocks.length });
    carry.set(owner, count === Math.floor(avail / price) ? avail % price : 0);
    const g = given.get(owner) ?? { chars: 0, blocks: 0 };
    g.chars += n(q.chars);
    g.blocks += count;
    if (count > 0) g.last = placed + blocks.length - 1;
    given.set(owner, g);
    lastId = n(q.id);
    lessons++;
  }
  return { given, blocks, lastId, lessons };
}

/**
 * One queue run. Starts the next monument when none is being built (only one whose design is approved: core `ready`), then places the
 * blocks the queued characters pay for. `ready` can be widened by tests.
 */
export async function runCommunity(s: Store, now: Date, ready: (slug: string) => boolean = (slug) => monument(slug)?.ready === true): Promise<CommunityRun> {
  const out: CommunityRun = { placed: 0, lessons: 0 };
  const rows = (await s.prepare("SELECT slug, ord, total, price, placed, run, reserved_at, started_at, finished_at FROM community_builds ORDER BY ord").all<Row>()).results;
  const reserved = await reserveDesigns(s, rows, ready, now);
  if (reserved.length) out.reserved = reserved;
  let current: Row | null | undefined = rows.find((r) => r.started_at != null && r.finished_at == null);
  if (!current) {
    current = await startNext(s, rows, ready, now);
    if (!current) return out;
    out.started = String(current.slug);
  }
  const slug = String(current.slug);
  const cells = monumentCells(slug);
  // D263: a Worker built without the private folder does not know this wonder: it waits, or a list of no cells would count as finished
  if (cells.length === 0) return out;
  // a release may redraw the part of the monument not built yet (the cells already placed keep their numbers, D168 2026-12-15): the total
  // follows the design from the next run on, and so does the price (below)
  const total = cells.length;
  let placed = n(current.placed);
  if (n(current.total) !== total) {
    const done = placed >= total;
    await s.batch([
      s.prepare(`UPDATE community_builds SET total = ?2${done ? ", finished_at = ?3" : ""} WHERE slug = ?1 AND finished_at IS NULL`, slug, total, ...(done ? [now.toISOString()] : [])),
      ...(done ? [s.prepare("UPDATE world_meta SET community = NULL WHERE id = 1"), ...openingStatements(s, slug)] : []),
    ]);
    if (done) {
      out.finished = slug;
      return out;
    }
  }
  // the price follows the pace in core (COMMUNITY): a change of the pace applies to the monument being built from this run on; the
  // blocks placed before keep the price they were paid with (world_actions.price), the carried remainders are characters and stay
  const def = monument(slug);
  const price = def ? monumentPrice(def, total) : n(current.price);
  const queue = (await s.prepare("SELECT id, owner_id, chars FROM community_queue ORDER BY id LIMIT ?1", COMMUNITY_LIMITS.lessonsPerRun).all<Row>()).results;
  if (queue.length === 0 || price <= 0) return out;
  const owners = [...new Set(queue.map((q) => String(q.owner_id)))];
  // the remainder each owner carries in this monument, and whether it is an account (a guest's block has no author)
  const known = (
    await s
      .prepare("SELECT o.id, o.kind, s.carry FROM owners o LEFT JOIN community_shares s ON s.owner_id = o.id AND s.slug = ?1 WHERE o.id IN (SELECT value FROM json_each(?2))", slug, JSON.stringify(owners))
      .all<Row>()
  ).results;
  const carry = new Map<string, number>();
  const user = new Set<string>();
  for (const r of known) {
    carry.set(String(r.id), n(r.carry));
    if (r.kind === "user") user.add(String(r.id));
  }

  const { given, blocks, lastId, lessons } = spendQueue(queue, carry, price, placed, total);
  out.lessons = lessons;
  if (out.lessons === 0) return out;

  const iso = now.toISOString();
  const ms = now.getTime();
  // three statements whatever the size of the run (one D1 batch is one transaction; json_each keeps the statement count fixed)
  const shares = [...given].map(([owner, g]) => {
    const last = g.last === undefined ? null : cells[g.last]!;
    return [owner, g.chars, g.blocks, carry.get(owner) ?? 0, last?.x ?? null, last?.y ?? null, last?.z ?? null];
  });
  const rowsJson = blocks.map((b) => {
    const cell = cells[b.seq]!;
    return [user.has(b.owner) ? b.owner : null, `community:${slug}:${b.seq}`, cell.x, cell.y, cell.z, chunkOf(cell.x), chunkOf(cell.z), cell.type, cell.rot];
  });
  const statements: D1PreparedStatement[] = [
    // the guard: a run that read the same state as another one (or as a merge or an account deletion since) fails here and changes nothing
    s.prepare("UPDATE community_builds SET run = ?2 WHERE slug = ?1", slug, n(current.run) + 1),
    s.prepare("DELETE FROM community_queue WHERE id <= ?1", lastId),
    s.prepare(
      `INSERT INTO community_shares(slug, owner_id, chars, blocks, carry, last_x, last_y, last_z)
       SELECT ?1, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'),
         json_extract(value, '$[4]'), json_extract(value, '$[5]'), json_extract(value, '$[6]') FROM json_each(?2) WHERE 1
       ON CONFLICT(slug, owner_id) DO UPDATE SET chars = chars + excluded.chars, blocks = blocks + excluded.blocks, carry = excluded.carry,
         last_x = COALESCE(excluded.last_x, last_x), last_y = COALESCE(excluded.last_y, last_y), last_z = COALESCE(excluded.last_z, last_z)`,
      slug,
      JSON.stringify(shares),
    ),
  ];
  if (rowsJson.length > 0) {
    // a block is signed by an account; a guest's block has no author. A cell taken meanwhile (it never is: the zone is reserved) is skipped
    statements.push(
      s.prepare(
        `INSERT INTO world_actions(owner_id, request_id, kind, x, y, z, cx, cz, type, rot, price, created_at, created_ms, community, slot)
         SELECT r.o, r.q, 'build', r.x, r.y, r.z, r.cx, r.cz, r.t, r.rot, ?2, ?3, ?4, 1, 0
         FROM (SELECT j.key AS k, json_extract(j.value, '$[0]') AS o, json_extract(j.value, '$[1]') AS q, json_extract(j.value, '$[2]') AS x, json_extract(j.value, '$[3]') AS y,
                 json_extract(j.value, '$[4]') AS z, json_extract(j.value, '$[5]') AS cx, json_extract(j.value, '$[6]') AS cz, json_extract(j.value, '$[7]') AS t, json_extract(j.value, '$[8]') AS rot
               FROM json_each(?1) j) r
         WHERE NOT EXISTS (SELECT 1 FROM world_blocks b WHERE b.x = r.x AND b.z = r.z AND b.y = r.y)
         ORDER BY r.k`,
        JSON.stringify(rowsJson),
        price,
        iso,
        ms,
      ),
    );
  }
  placed += blocks.length;
  const finished = placed >= total;
  statements.push(s.prepare(`UPDATE community_builds SET placed = ?2, price = ?3${finished ? ", finished_at = ?4" : ""} WHERE slug = ?1`, slug, placed, price, ...(finished ? [iso] : [])));
  // the lessons stop queueing until the next monument starts (the next run)
  if (finished) statements.push(s.prepare("UPDATE world_meta SET community = NULL WHERE id = 1"), ...openingStatements(s, slug), ...(def?.board ? [nameStatement(s, def.board, iso)] : []));
  await s.batch(statements);
  out.placed = blocks.length;
  if (finished) out.finished = slug;
  return out;
}

/** the two small tables that say how far every shared building is ('blocked': its place was taken, it is nowhere; for a batch, `sharedFrom` reads the answers) */
export const SHARED_SQL = ["SELECT slug, reserved_at, finished_at, x0, z0, x1, z1 FROM community_builds", "SELECT id, x, z, status FROM community_ideas WHERE status IN ('waiting', 'active', 'done')"] as const;
/**
 * D237: every building that everybody shares, for the one rule of core (sharedBuildings.ts). A wonder the campaign has no row for keeps nothing; one
 * not reserved yet keeps its whole rectangle, as the world trigger does.
 */
export function sharedFrom(builds: readonly Row[], ideas: readonly Row[]): SharedBuilding[] {
  const wonders = builds.flatMap((r): SharedBuilding[] => {
    const id = String(r.slug);
    const parts = WONDER_PARTS[id] ?? { island: [], walls: [], ring: [] };
    const zone = (): Runs => Array.from({ length: n(r.z1) - n(r.z0) + 1 }, (_, i) => [n(r.z0) + i, n(r.x0), n(r.x1)] as const);
    return [{ id, done: r.finished_at != null, ...parts, ...(r.reserved_at == null && r.finished_at == null ? { island: zone() } : {}) }];
  });
  const kept = Object.keys(KEPT_BUILDS).map((id): SharedBuilding => ({ id, done: true, ...WONDER_PARTS[id]! }));
  return [...wonders, ...kept, ...ideas.flatMap((r) => communityBuilding(String(r.id), { x: n(r.x), z: n(r.z) }, r.status as "waiting" | "active" | "done") ?? [])];
}
/** all of them now, with the blueprints among them that are built or finished (one round trip, a dozen rows) */
export async function sharedWorld(s: Store): Promise<{ buildings: SharedBuilding[]; ideas: ReturnType<typeof ideasOf> }> {
  const [builds, ideas] = await s.batch(SHARED_SQL.map((sql) => s.prepare(sql)));
  return { buildings: sharedFrom(builds!.results, ideas!.results), ideas: ideasOf(ideas!.results) };
}

/** the row of cells outside a wonder's land; its parts never change while the Worker runs, so it is worked out once */
const outerRings = new Map<string, Runs>();
function outerRing(b: SharedBuilding): Runs {
  // not reserved yet: the island is the whole rectangle for the moment
  const key = `${b.id}:${b.island === WONDER_PARTS[b.id]?.island}`;
  let ring = outerRings.get(key);
  if (!ring) {
    const land = new Set([...columnsOf(b.island), ...columnsOf(b.walls)].map(([x, z]) => `${x},${z}`));
    outerRings.set(key, (ring = runsOf(columnsOf(b.ring).filter(([x, z]) => !land.has(`${x},${z}`)))));
  }
  return ring;
}

/** the current monument, how far it is and this person's share; null when none is being built (the campaign is over or not started) */
export function communityRoutes(app: Hono<AppEnv>): void {
  // the shared buildings: what the page needs for the rule and the outline drawn in the world
  app.get("/api/v1/community/land", async (c) => {
    const s = c.get("store");
    const [builds, ideas] = await s.batch(SHARED_SQL.map((sql) => s.prepare(sql)));
    c.header("Cache-Control", "public, max-age=600");
    const list = ideas!.results.map((r) => ({ id: String(r.id), x: n(r.x), z: n(r.z), status: r.status as CommunityLand["ideas"][number]["status"] }));
    const copy = (runs: Runs) => runs.map(([z, x0, x1]): [number, number, number] => [z, x0, x1]);
    // D262: of a wonder not finished yet the page needs only what is closed, its land and the row outside it; where its walls will stand is not told
    const wonders = sharedFrom(builds!.results, []).map((b) => ({
      id: b.id,
      done: b.done,
      island: copy(b.done ? [] : b.island),
      walls: copy(b.done ? b.walls : []),
      ring: copy(b.done ? b.ring : outerRing(b)),
    }));
    // D215: the islands waiting their turn are outlined like a wonder's land; the one being built has its own drawing
    const waiting = sharedFrom([], ideas!.results).filter((b) => !b.done && !b.wants && b.at);
    const runs = [
      ...wonders.flatMap((w) => (w.done ? w.walls : copy(WONDER_PARTS[w.id]?.island ?? w.island))),
      ...waiting.flatMap((b) => b.island.map(([z, x0, x1]): [number, number, number] => [z + b.at!.z, x0 + b.at!.x, x1 + b.at!.x])),
    ].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return c.json({ runs, wonders, ideas: list } satisfies CommunityLand);
  });
  app.get("/api/v1/community", async (c) => {
    const s = c.get("store");
    const active = "SELECT slug, ord, total, placed, price FROM community_builds WHERE started_at IS NOT NULL AND finished_at IS NULL ORDER BY ord LIMIT 1";
    const { owner, results } = await readBatch(c, (o) => [
      s.prepare(active),
      s.prepare("SELECT blocks, carry, last_x, last_y, last_z FROM community_shares WHERE owner_id = ?1 AND slug = (SELECT slug FROM community_builds WHERE started_at IS NOT NULL AND finished_at IS NULL ORDER BY ord LIMIT 1)", o),
      s.prepare("SELECT SUM(chars) AS chars FROM community_queue WHERE owner_id = ?1", o),
      s.prepare("SELECT balance, built FROM world_wallet WHERE owner_id = ?1", o),
      gameBannerStatement(s, o),
    ]);
    const row = owner ? results[0]!.results[0] : (await s.prepare(active).first<Row>()) ?? undefined;
    // nobody without a cookie has finished a lesson yet
    const game: Pick<CommunityStatus, "gameBanner"> = owner && results[4]!.results.length ? { gameBanner: true } : {};
    if (!row) return c.json({ active: null, ...game } satisfies CommunityStatus);
    const def = monument(String(row.slug));
    const total = Math.max(1, n(row.total));
    const centre: [number, number] = def ? [Math.round((def.zone.x0 + def.zone.x1) / 2), Math.round((def.zone.z0 + def.zone.z1) / 2)] : [0, 0];
    const share = owner ? results[1]!.results[0] : undefined;
    const mine = n(share?.blocks);
    const price = Math.max(1, def ? monumentPrice(def, total) : n(row.price));
    const pending = owner ? n(results[2]!.results[0]?.chars) : 0;
    const charsToNext = Math.max(0, price - n(share?.carry) - pending);
    const last: [number, number, number] | null = share?.last_x != null ? [n(share.last_x), n(share.last_y), n(share.last_z)] : null;
    const paid = n(share?.carry) + pending;
    const next = Array.from({ length: Math.floor(paid / price) + NEXT_TYPES }, (_, i) => monumentTypeAt(String(row.slug), n(row.placed) + i)).flatMap((type) => (type === undefined ? [] : [{ type, color: blockType(type)?.color ?? "" }]));
    const wallet = owner ? results[3]!.results[0] : undefined;
    const unspent = wallet && n(wallet.built) === 0 ? n(wallet.balance) : null;
    return c.json({ ...game, active: { slug: String(row.slug), ord: n(row.ord), count: MONUMENTS.length, placed: n(row.placed), total, mine, charsToNext, price, paid, next, unspent, centre, zone: def ? { ...def.zone } : undefined, last } } satisfies CommunityStatus);
  });
}

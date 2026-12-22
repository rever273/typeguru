import type { Context, Hono } from "hono";
import { CommunityOptOutRequestSchema, type CommunityIdeaState } from "@typeguru/contracts";
import { communityBuild, communityArea, communityIslandRuns, communityBlueprint, communityColumns, communityPlaced, communityVerdict, communityWant, inCommunityArea, chunkOf, type CommunityBlueprint, type CommunityOrigin } from "@typeguru/core";
import type { ZodType } from "zod";
import { ApiError } from "./errors.js";
import { hit, LIMITS } from "./limits.js";
import { accountOf, readOwner, writeOwner } from "./owner.js";
import { ensureOwnerStatement, type Store } from "./store.js";
import type { AppEnv, Deps } from "./types.js";

/**
 * D211: community ideas. A blueprint of the core registry (communityIdeas.ts) is built by everybody on a fixed place, one shared idea that
 * every person sees beside their own. The table community_ideas holds the place (the origin) and the state of each blueprint; the blocks
 * inside the area of an active one are checked here (the trigger of world_actions stays as it is: changing a trigger changes the schema
 * the deploy check pins). Progress is counted by the server from the blocks that stand, after every change inside the area; the page only
 * reads the stored number (one small row), never counts.
 *
 * D215: the blueprints are a queue (community_ideas.ord). One is 'active'; the 'waiting' ones keep their island's columns in
 * community_reserved (the trigger refuses any change there). The batch that writes a finish activates the next one and frees its columns.
 */

const n = (v: unknown): number => Number(v ?? 0);
/** how close to the total the count is checked against the blocks that stand */
const NEAR_END = 20;
/** how often the cron counts a nearly finished blueprint again (a count reads its area) */
const RECOUNT_MINUTES = 5;

export interface ActiveIdea {
  blueprint: CommunityBlueprint;
  origin: CommunityOrigin;
}

/** the blueprints being built now (active ones that the registry knows): one read of a table of a few rows */
export async function activeIdeas(s: Store): Promise<ActiveIdea[]> {
  return (await allIdeas(s)).filter((i) => i.active);
}

/** every blueprint with a place, finished ones too (a retry of a build must be recognised after the idea is done): one read of a few rows */
export async function allIdeas(s: Store): Promise<Array<ActiveIdea & { active: boolean }>> {
  const rows = (await s.prepare("SELECT id, x, z, status FROM community_ideas WHERE status IN ('active', 'done')").all<Record<string, unknown>>()).results;
  return rows.flatMap((r) => {
    const blueprint = communityBlueprint(String(r.id));
    return blueprint ? [{ blueprint, origin: { x: n(r.x), z: n(r.z) }, active: r.status === "active" }] : [];
  });
}

/**
 * D215: activates the first waiting blueprint when none is active, and frees its island. Both statements decide from the table itself, so
 * running them twice (two builders finishing at once, the cron) activates exactly one. The delete scans community_reserved, so these run
 * only when a building is finished or the queue stands still.
 */
const activationStatements = (s: Store): D1PreparedStatement[] => [
  s.prepare(
    `UPDATE community_ideas SET status = 'active' WHERE id = (SELECT id FROM community_ideas WHERE status = 'waiting' ORDER BY ord LIMIT 1)
       AND NOT EXISTS (SELECT 1 FROM community_ideas WHERE status = 'active')`,
  ),
  s.prepare("DELETE FROM community_reserved WHERE slug IN (SELECT id FROM community_ideas WHERE status = 'active')"),
];

/**
 * The cron's look at the queue (a few rows): starts the next blueprint when none is active (a migration or an older release finished the last
 * one), and counts an active one that was never counted (a blueprint over blocks that already stand starts with them). Near the end it is
 * counted again every few minutes: the count after the last block may have failed (or an older release had none), and with every cell full
 * nobody could ask for another. Once an hour it is counted whatever the stored number says: steps lost one by one, or blocks built under an
 * older release that did not know the building, could leave the number too low to ever come near the end.
 */
export async function advanceIdeas(s: Store, nowIso: string): Promise<void> {
  const rows = (await s.prepare("SELECT id, status, placed, counted_rev FROM community_ideas WHERE status IN ('active', 'waiting')").all<Record<string, unknown>>()).results;
  const active = rows.find((r) => r.status === "active");
  if (!active && !rows.length) return;
  if (active && n(active.counted_rev) > 0) {
    const minute = new Date(nowIso).getUTCMinutes();
    if (minute % RECOUNT_MINUTES !== 0) return;
    const total = communityBlueprint(String(active.id))?.total;
    if (total === undefined || (minute !== 0 && n(active.placed) < total - NEAR_END)) return;
  }
  if (!active) await s.batch(activationStatements(s));
  for (const i of await activeIdeas(s)) await recountIdea(s, i, nowIso);
}

/** the blueprints whose area holds a column */
export const ideasAt = (ideas: readonly ActiveIdea[], x: number, z: number): ActiveIdea[] => ideas.filter((i) => inCommunityArea(i.blueprint, i.origin, x, z));

export { communityBuild };

/**
 * Counts the blocks of a blueprint that stand (one indexed read of the few chunks of its area) and stores the number with the world revision
 * it was counted at (an older count never overwrites a newer one). When every block stands the idea is done: it leaves everybody's list and the
 * area opens like any other land.
 */
/** the blocks standing in an idea's area (above the land), by cell: one indexed read of the few chunks of the area */
async function standingIn(s: Store, idea: ActiveIdea): Promise<Map<string, { type: string; rot: number }>> {
  const a = communityArea(idea.blueprint, idea.origin);
  const chunks = (lo: number, hi: number): string => {
    const out: number[] = [];
    for (let c = chunkOf(lo); c <= chunkOf(hi); c++) out.push(c);
    return out.join(", ");
  };
  const rows = (await s.prepare(`SELECT x, y, z, type, rot FROM world_blocks WHERE cx IN (${chunks(a.x0, a.x1)}) AND cz IN (${chunks(a.z0, a.z1)}) AND y > 0 AND x BETWEEN ?1 AND ?2 AND z BETWEEN ?3 AND ?4`, a.x0, a.x1, a.z0, a.z1).all<Record<string, unknown>>()).results;
  return new Map(rows.map((r) => [`${n(r.x)},${n(r.y)},${n(r.z)}`, { type: String(r.type), rot: n(r.rot) }]));
}

export async function recountIdea(s: Store, idea: ActiveIdea, nowIso: string): Promise<{ placed: number; done: boolean }> {
  const a = communityArea(idea.blueprint, idea.origin);
  const chunks = (lo: number, hi: number): string => {
    const out: number[] = [];
    for (let c = chunkOf(lo); c <= chunkOf(hi); c++) out.push(c);
    return out.join(", ");
  };
  // cx and cz in lists of integers computed here (never text of a request), so the planner can seek the chunk index for every pair
  for (let attempt = 0; attempt < 3; attempt++) {
    const done = await recountOnce(s, idea, nowIso, a, chunks);
    if (done !== null) return done;
  }
  // blocks of the area kept going under the count: the idea stays active, and those removals' own changes count again
  return { placed: idea.blueprint.blocks.length - 1, done: false };
}

/** one count; null when a block of the area went between the read and the write (the finish is then not written and the count is made again) */
async function recountOnce(s: Store, idea: ActiveIdea, nowIso: string, a: { x0: number; z0: number; x1: number; z1: number }, chunks: (lo: number, hi: number) => string): Promise<{ placed: number; done: boolean } | null> {
  const [meta, rows] = await s.batch([
    s.prepare("SELECT revision FROM world_meta WHERE id = 1"),
    s.prepare(`SELECT x, y, z, type, rot FROM world_blocks WHERE cx IN (${chunks(a.x0, a.x1)}) AND cz IN (${chunks(a.z0, a.z1)}) AND y > 0 AND x BETWEEN ?1 AND ?2 AND z BETWEEN ?3 AND ?4`, a.x0, a.x1, a.z0, a.z1),
  ]);
  const standing = new Map(rows!.results.map((r) => [`${n(r.x)},${n(r.y)},${n(r.z)}`, { type: String(r.type), rot: n(r.rot) }]));
  const placed = communityPlaced(idea.blueprint, idea.origin, (x, y, z) => standing.get(`${x},${y},${z}`));
  const total = idea.blueprint.blocks.length;
  // a finished building is locked like a finished monument: the columns of its blocks are reserved for good (the trigger refuses any change
  // there, an administrator's too); the land round it is ordinary again
  // the finish is written only while no block of the area went after the revision the blocks were read at: a removal in between would lock a
  // hole. Only removals inside the area count (a build cannot empty a cell, and changes elsewhere in the world must not hold the finish off:
  // a busy world would leave a complete idea active for good); the actions after the read are a short range of the primary key
  const same = "NOT EXISTS (SELECT 1 FROM world_actions WHERE id > ?3 AND kind IN ('destroy', 'undo') AND x BETWEEN ?6 AND ?7 AND z BETWEEN ?8 AND ?9)";
  await s.batch([
    s.prepare(
      `UPDATE community_ideas SET placed = ?2, counted_rev = ?3, cells_ver = cells_ver + 1,
         status = CASE WHEN ?2 >= ?4 AND ${same} THEN 'done' ELSE status END, finished_at = CASE WHEN ?2 >= ?4 AND ${same} THEN ?5 ELSE finished_at END
       WHERE id = ?1 AND status = 'active' AND counted_rev <= ?3`,
      idea.blueprint.id,
      placed,
      n(meta!.results[0]?.revision),
      total,
      nowIso,
      a.x0,
      a.x1,
      a.z0,
      a.z1,
    ),
    s.prepare(
      "INSERT OR IGNORE INTO community_reserved(x, z, slug) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), ?1 FROM json_each(?2) WHERE EXISTS (SELECT 1 FROM community_ideas WHERE id = ?1 AND status = 'done')",
      idea.blueprint.id,
      JSON.stringify(communityColumns(idea.blueprint, idea.origin)),
    ),
    ...(placed >= total ? activationStatements(s) : []),
  ]);
  if (placed < total) return { placed, done: false };
  const row = await s.prepare("SELECT status FROM community_ideas WHERE id = ?1", idea.blueprint.id).first<Record<string, unknown>>();
  if (row?.status !== "done") return null;
  // the next one of the queue is counted at once
  for (const next of await activeIdeas(s)) if (next.blueprint.id !== idea.blueprint.id) await recountIdea(s, next, nowIso);
  return { placed, done: true };
}

/** a block that appeared (+1) or went (-1) */

export interface IdeaChange {
  x: number;
  y: number;
  z: number;
  type: string;
  rot: number;
  delta: 1 | -1;
}

/**
 * The progress follows each change by one, without reading the area again (blocks change only through build, destroy and undo, and only the
 * blueprint's own block of a cell counts). Reaching the total is confirmed by a full count, which is also what finishes the idea.
 */
export async function bumpIdeas(s: Store, ideas: readonly ActiveIdea[], changes: readonly IdeaChange[], nowIso: string): Promise<void> {
  for (const i of ideas) {
    const exact = changes.filter((c) => {
      const want = communityWant(i.blueprint, i.origin, c.x, c.y, c.z);
      return want && want.type === c.type && want.rot === c.rot;
    });
    if (!exact.length) continue;
    const delta = exact.reduce((sum, c) => sum + c.delta, 0);
    const total = i.blueprint.blocks.length;
    const row = await s
      .prepare("UPDATE community_ideas SET placed = MAX(0, MIN(?3, placed + ?2)), cells_ver = cells_ver + 1 WHERE id = ?1 AND status = 'active' RETURNING placed", i.blueprint.id, delta, total)
      .first<Record<string, unknown>>();
    // near the end the stored number is checked against the world: a lost step of the count must not leave the idea stuck one block short
    if (row && n(row.placed) >= total - NEAR_END) await recountIdea(s, i, nowIso);
  }
}

/** the same for a change read from the world just now (one read of the small table of ideas) */
export async function bumpAround(s: Store, changes: readonly IdeaChange[], nowIso: string): Promise<void> {
  const ideas = await activeIdeas(s);
  if (ideas.length) await bumpIdeas(s, ideas, changes, nowIso);
}

/** recounts the blueprints whose area holds one of the columns (nothing when none does: one read of the small table) */
export async function recountAround(s: Store, columns: ReadonlyArray<readonly [number, number]>, nowIso: string): Promise<void> {
  const ideas = await activeIdeas(s);
  if (!ideas.length) return;
  const hit = new Set<ActiveIdea>();
  for (const [x, z] of columns) for (const i of ideasAt(ideas, x, z)) hit.add(i);
  for (const i of hit) await recountIdea(s, i, nowIso);
}

/** runs after the answer where the platform allows (the page does not wait for a count); in tests there is no context, so it is awaited */
export async function afterAnswer(c: Context<AppEnv>, work: Promise<unknown>): Promise<void> {
  const safe = work.catch(() => undefined);
  try {
    c.executionCtx.waitUntil(safe);
  } catch {
    await safe;
  }
}

export function communityIdeaRoutes(app: Hono<AppEnv>, deps: Deps, smallBody: <T>(c: Context<AppEnv>, schema: ZodType<T>, max?: number) => Promise<T>): void {
  // the ideas this person sees: the active ones they have not left (everybody, a visitor too), with the stored progress
  app.get("/api/v1/world/community-ideas", async (c) => {
    const s = c.get("store");
    const owner = await readOwner(c);
    const [ideas, left] = await s.batch([
      // the same order as the cells route (the oldest active idea first): the page shows the first one and asks for its cells
      s.prepare("SELECT id, x, z, placed, status FROM community_ideas WHERE status IN ('active', 'done') ORDER BY created_at, id"),
      s.prepare("SELECT idea_id FROM community_idea_optout WHERE owner_id = ?1", owner ?? ""),
    ]);
    const out = new Set(left!.results.map((r) => String(r.idea_id)));
    // an idea the person declined is still listed (so it can be taken back from the Ideas window): the page shows no ghosts or hint for it
    // finished ones are listed apart: the page keeps sketches and plans off their locked columns
    const finished = ideas!.results.flatMap((r) => (r.status === "done" ? [{ id: String(r.id), x: n(r.x), z: n(r.z) }] : []));
    const list: CommunityIdeaState[] = ideas!.results.filter((r) => r.status === "active").flatMap((r) => {
      const bp = communityBlueprint(String(r.id));
      return bp ? [{ id: bp.id, x: n(r.x), z: n(r.z), total: bp.total, placed: Math.min(n(r.placed), bp.total), optedOut: out.has(bp.id) }] : [];
    });
    c.header("Cache-Control", "private, no-store");
    return c.json({ ideas: list, finished });
  });

  // where the blueprint stands now, wherever the page's camera is: the indexes of the blueprint's blocks that do not stand yet (the registry is the
  // same on both sides). One indexed read of the area's chunks; the page asks when it opens and now and then, and the answer may be kept a few seconds
  // One row is read per call. The list itself is made once per version of the idea (cells_ver rises with every change of a blueprint cell and
  // every count) and kept in the data centre's cache under that version, so it cannot be older than the row it was asked with.
  app.get("/api/v1/world/community-ideas/cells", async (c) => {
    const s = c.get("store");
    const ip = c.req.header("CF-Connecting-IP");
    if (ip && !(await hit(s, LIMITS.communityCellsPerIp, ip, deps.now().getTime(), c.env.BETTER_AUTH_SECRET))) throw new ApiError(429, "RATE_LIMITED", "Too many requests. Try again later.");
    c.header("Cache-Control", "public, max-age=60");
    const row = await s.prepare("SELECT id, x, z, cells_ver FROM community_ideas WHERE status = 'active' ORDER BY created_at, id LIMIT 1").first<Record<string, unknown>>();
    const blueprint = row && communityBlueprint(String(row.id));
    if (!row || !blueprint) return c.json({ id: null, missing: [] });
    const key = `https://cache.typeguru.invalid/community-cells/${blueprint.id}/${n(row.x)}/${n(row.z)}/${n(row.cells_ver)}`;
    try {
      const cached = await caches.default.match(new Request(key));
      if (cached) return c.json(await cached.json());
    } catch { /* no cache: the list is made again */ }
    const origin = { x: n(row.x), z: n(row.z) };
    const standing = await standingIn(s, { blueprint, origin });
    const missing: number[] = [];
    blueprint.blocks.forEach((b, i) => {
      const have = standing.get(`${b.x + origin.x},${b.y},${b.z + origin.z}`);
      if (!have || have.type !== b.type || have.rot !== b.rot) missing.push(i);
    });
    const body = { id: blueprint.id, missing };
    try {
      await caches.default.put(new Request(key), new Response(JSON.stringify(body), { headers: { "Cache-Control": "public, max-age=86400", "Content-Type": "application/json" } }));
    } catch { /* the next call reads again */ }
    return c.json(body);
  });

  // a person leaves an idea for good: stored for their owner (a guest's own row becomes the account's in the merge)
  app.post("/api/v1/world/community-ideas/optout", async (c) => {
    const body = await smallBody(c, CommunityOptOutRequestSchema, 256);
    const s = c.get("store");
    const now = deps.now();
    const account = await accountOf(c);
    const ip = c.req.header("CF-Connecting-IP");
    // a visitor with no cookie becomes a guest here: the same per-address limit as any guest write of the world
    if (!account && ip && !(await hit(s, LIMITS.worldGuestPerIp, ip, now.getTime(), c.env.BETTER_AUTH_SECRET))) throw new ApiError(429, "WORLD_RATE_LIMITED", "Too many changes at once. Slow down a little.");
    const owner = await writeOwner(c);
    const known = await s.prepare("SELECT 1 AS yes FROM community_ideas WHERE id = ?1", body.id).first();
    if (!known) throw new ApiError(404, "NOT_FOUND", "Unknown community idea");
    await s.batch([
      ...(owner.kind === "guest" ? [ensureOwnerStatement(s, owner.id, now.toISOString())] : []),
      s.prepare("INSERT OR IGNORE INTO community_idea_optout(owner_id, idea_id, created_at) VALUES (?1, ?2, ?3)", owner.id, body.id, now.toISOString()),
    ]);
    return c.json({ ok: true });
  });

  // the way back: a person who declined takes the idea again (their own row only: the owner comes from the session)
  app.post("/api/v1/world/community-ideas/optin", async (c) => {
    const body = await smallBody(c, CommunityOptOutRequestSchema, 256);
    const owner = await readOwner(c);
    if (owner) await c.get("store").prepare("DELETE FROM community_idea_optout WHERE owner_id = ?1 AND idea_id = ?2", owner, body.id).run();
    return c.json({ ok: true });
  });
}

/**
 * does a rectangle (a home's plot) take a column of an idea's island: the island is what the idea keeps, the same rule as the page's
 * (inCommunityNoGo); the sea in the corners of the island's bounding rectangle stays free (owner's decision, 2026-12-22)
 */
export function overlapsIdea(id: string, ox: number, oz: number, x0: number, z0: number, x1: number, z1: number): boolean {
  const bp = communityBlueprint(id);
  if (!bp) return false;
  const o = { x: ox, z: oz };
  const a = communityArea(bp, o);
  if (a.x0 > x1 || a.x1 < x0 || a.z0 > z1 || a.z1 < z0) return false;
  // from the island runs: the blueprint is not drawn for this
  return communityIslandRuns(id, o).some(([z, left, right]) => z >= z0 && z <= z1 && left <= x1 && right >= x0);
}

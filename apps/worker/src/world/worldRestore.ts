import type { Context, Hono } from "hono";
import { type WorldAdminRemover, WorldAllowRequestSchema, type WorldLost, WorldLostRestoreRequestSchema, WorldPlaceRestoreRequestSchema, type WorldRestoreResult } from "@typeguru/contracts";
import { BLOCK_TYPES, blockType, CARE, chunkOf, inCommunityArea, isFloating, isWallDecor, placeIn, placementError, SEA_PIECE_REACH, slotOf } from "@typeguru/core";
import { sharedWorld } from "../community.js";
import { ApiError } from "../errors.js";
import { hit, LIMITS } from "../limits.js";
import { accountOf } from "../owner.js";
import { n, type Row } from "../routes/rows.js";
import type { Store } from "../store.js";
import type { AppEnv, Deps } from "../types.js";
import { marksSince, span } from "../worldCare.js";
import { cellKey, DAY, SIDES } from "./worldCells.js";
import { activeIdeas, bumpAround } from "../worldCommunityIdeas.js";
import { administrator, smallBody } from "./worldRequest.js";

/** D226: putting removed blocks back: the author's own, or everything one person broke, by an administrator. */

/** blocks one step puts back */
const STEP = 100;
const DECOR_TYPES = BLOCK_TYPES.filter((t) => isWallDecor(t.id)).map((t) => `'${t.id}'`).join(", ");
/** the later action `l` and this block are wall decor on different walls of one cell (D154): each has a place of its own there */
const otherWall = (type: string, rot: string): string => `(l.rot <> ${rot} AND l.type IN (${DECOR_TYPES}) AND ${type} IN (${DECOR_TYPES}))`;
/** a removal of somebody else's block (not an administrator's, not a bulk one, not an owner's cleaning of additions to their building) whose cell nothing happened to since: a hole that can be filled */
const HOLE = `d.foreign_destroy = 1
  AND NOT EXISTS (SELECT 1 FROM world_actions l WHERE l.x = d.x AND l.z = d.z AND l.y = d.y AND l.id > d.id AND NOT ${otherWall("d.type", "d.rot")})`;
const HOLE_COLUMNS = "d.id, d.owner_id, d.block_id, d.x, d.y, d.z, d.type, d.rot, d.block_creator, d.block_created_at, d.solid";

/**
 * Puts blocks back where they stood, as their author's, for nothing. Each is an ordinary `build` in the append-only history (so every page sees
 * it), written with no actor and community = 1 like the bulk removal: no person's wallet, pace or limits are touched; the block then gets its own old
 * id (whose block is older decides about prices and rights, D151, and its build action says who built it), its author and its date. What the trigger would check is checked here: the cell is free, something holds the block, no monument, community build, home
 * fixture or other person's home plot is in the way (D228: an administrator also repairs wonders and kept buildings). A block that cannot stand now is left out.
 */
async function putBack(s: Store, holes: Row[], now: Date, by: "author" | "admin"): Promise<Row[]> {
  // a removal near by between the read and the write holds the whole step off: it is made again (the page offers a loss only once)
  for (let attempt = 0; attempt < 3; attempt++) {
    const back = await putBackOnce(s, holes, now, by);
    if (back !== null) return back;
  }
  return [];
}

/** the blocks that can stand in the world as it is, in the order they go up */
function fitting(holes: Row[], standing: Row[]): Row[] {
  const whole = new Map<string, { type: string; rot: number }>();
  const decor = new Map<string, Array<{ type: string; rot: number }>>();
  const add = (x: number, y: number, z: number, type: string, rot: number): void => {
    if (isWallDecor(type)) decor.set(cellKey(x, y, z), [...(decor.get(cellKey(x, y, z)) ?? []), { type, rot }]);
    else whole.set(cellKey(x, y, z), { type, rot });
  };
  for (const r of standing) add(n(r.x), n(r.y), n(r.z), String(r.type), n(r.rot));
  const first = (x: number, y: number, z: number) => whole.get(cellKey(x, y, z)) ?? decor.get(cellKey(x, y, z))?.[0];
  const map = {
    has: (x: number, y: number, z: number) => first(x, y, z) !== undefined,
    typeAt: (x: number, y: number, z: number) => first(x, y, z)?.type,
    rotAt: (x: number, y: number, z: number) => first(x, y, z)?.rot,
    decorRots: (x: number, y: number, z: number) => (whole.has(cellKey(x, y, z)) ? [] : (decor.get(cellKey(x, y, z)) ?? []).map((d) => d.rot)),
    land: 1,
  };
  // the lowest first; a block may need one that is put back after it (a beam held at its far end, decor on its wall), so until nothing more fits
  let left = [...holes].sort((a, b) => n(a.y) - n(b.y) || n(a.id) - n(b.id));
  const fit: typeof left = [];
  for (let more = true; more; ) {
    more = false;
    const rest: typeof left = [];
    for (const h of left) {
      const [x, y, z, type, rot] = [n(h.x), n(h.y), n(h.z), String(h.type), n(h.rot)] as const;
      if (placementError(map, type, x, y, z, rot) !== null) {
        rest.push(h);
        continue;
      }
      add(x, y, z, type, rot);
      fit.push(h);
      more = true;
    }
    left = rest;
  }
  return fit;
}

/** one try; null when blocks could stand and none was written (the world changed under it) */
async function putBackOnce(s: Store, holes: Row[], now: Date, by: "author" | "admin"): Promise<Row[] | null> {
  if (!holes.length) return [];
  const columns = new Map<string, [number, number]>();
  for (const h of holes) {
    for (const [dx, dz] of [[0, 0], ...SIDES] as const) columns.set(`${n(h.x) + dx},${n(h.z) + dz}`, [n(h.x) + dx, n(h.z) + dz]);
    // a boat or a buoy looks for land farther away
    if (isFloating(String(h.type)))
      for (let dx = -SEA_PIECE_REACH; dx <= SEA_PIECE_REACH; dx++) for (let dz = -SEA_PIECE_REACH; dz <= SEA_PIECE_REACH; dz++) columns.set(`${n(h.x) + dx},${n(h.z) + dz}`, [n(h.x) + dx, n(h.z) + dz]);
  }
  const revision = n((await s.prepare("SELECT revision FROM world_meta WHERE id = 1").first<Row>())?.revision);
  const cells = JSON.stringify(holes.map((h) => [n(h.id), n(h.x), n(h.z), n(h.y), h.block_creator ?? null]));
  const [standing, closed, ideas, shared] = await Promise.all([
    s.prepare("SELECT x, y, z, type, rot FROM world_blocks WHERE (x, z) IN (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?1))", JSON.stringify([...columns.values()])).all<Row>(),
    s
      .prepare(
        `SELECT json_extract(j.value, '$[0]') AS id FROM json_each(?1) j
         WHERE (?3 = 0 AND (EXISTS (SELECT 1 FROM community_reserved r WHERE r.x = json_extract(j.value, '$[1]') AND r.z = json_extract(j.value, '$[2]'))
             OR EXISTS (SELECT 1 FROM community_builds b WHERE b.reserved_at IS NULL AND json_extract(j.value, '$[1]') BETWEEN b.x0 AND b.x1 AND json_extract(j.value, '$[2]') BETWEEN b.z0 AND b.z1)))
           OR EXISTS (SELECT 1 FROM world_tower t WHERE t.status = 'active' AND json_extract(j.value, '$[1]') BETWEEN t.x0 - 1 AND t.x1 + 1 AND json_extract(j.value, '$[2]') BETWEEN t.z0 - 1 AND t.z1 + 1)
           OR EXISTS (SELECT 1 FROM world_homes h WHERE json_extract(j.value, '$[1]') BETWEEN h.min_x AND h.max_x AND json_extract(j.value, '$[2]') BETWEEN h.min_z AND h.max_z
                AND h.status IN ('building', 'completed') AND (h.expires_ms IS NULL OR h.expires_ms > ?2)
                AND (h.owner_id IS NOT json_extract(j.value, '$[4]') OR (h.tree_x = json_extract(j.value, '$[1]') AND h.tree_z = json_extract(j.value, '$[2]'))
                  OR (h.plaque_x = json_extract(j.value, '$[1]') AND h.plaque_z = json_extract(j.value, '$[2]') AND h.plaque_y = json_extract(j.value, '$[3]'))))`,
        cells,
        now.getTime(),
        by === "admin" ? 1 : 0,
      )
      .all<Row>(),
    activeIdeas(s),
    // D237: an author's block does not come back beside a shared building either
    by === "admin" ? null : sharedWorld(s),
  ]);
  const shut = new Set(closed.results.map((r) => n(r.id)));
  const open = holes.filter((h) => !shut.has(n(h.id)) && blockType(String(h.type)) && !ideas.some((i) => inCommunityArea(i.blueprint, i.origin, n(h.x), n(h.z))) && !shared?.buildings.some((b) => placeIn(b, n(h.x), n(h.z))));
  const fit = fitting(open, standing.results);
  if (!fit.length) return [];
  const list = JSON.stringify(fit.map((h) => [n(h.id), n(h.x), n(h.y), n(h.z), chunkOf(n(h.x)), chunkOf(n(h.z)), String(h.type), n(h.rot), Math.max(1, blockType(String(h.type))!.cost), slotOf(String(h.type), n(h.rot)), n(h.block_id)]));
  const xs = fit.map((h) => n(h.x));
  const zs = fit.map((h) => n(h.z));
  const tag = `restore-${by}-${crypto.randomUUID().slice(0, 12)}-`;
  const [, , done] = await s.batch([
    s.prepare(
      `INSERT INTO world_actions(owner_id, request_id, kind, x, y, z, cx, cz, type, rot, price, created_at, created_ms, rule, slot, community)
       SELECT NULL, ?2 || json_extract(j.value, '$[0]') || ':' || json_extract(j.value, '$[10]'), 'build', json_extract(j.value, '$[1]'), json_extract(j.value, '$[2]'), json_extract(j.value, '$[3]'), json_extract(j.value, '$[4]'), json_extract(j.value, '$[5]'),
         json_extract(j.value, '$[6]'), json_extract(j.value, '$[7]'), json_extract(j.value, '$[8]'), ?3, ?4, 'restore', json_extract(j.value, '$[9]'), 1
       FROM json_each(?1) j
       WHERE NOT EXISTS (SELECT 1 FROM world_actions l WHERE l.x = json_extract(j.value, '$[1]') AND l.z = json_extract(j.value, '$[3]') AND l.y = json_extract(j.value, '$[2]') AND l.id > json_extract(j.value, '$[0]')
           AND NOT ${otherWall("json_extract(j.value, '$[6]')", "json_extract(j.value, '$[7]')")})
         AND NOT EXISTS (SELECT 1 FROM world_blocks b WHERE b.x = json_extract(j.value, '$[1]') AND b.z = json_extract(j.value, '$[3]') AND b.y = json_extract(j.value, '$[2]') AND (b.slot = 0 OR json_extract(j.value, '$[9]') = 0 OR b.slot = json_extract(j.value, '$[9]')))
         AND NOT EXISTS (SELECT 1 FROM world_actions g WHERE g.id > ?5 AND g.kind IN ('destroy', 'undo') AND g.x BETWEEN ?6 AND ?7 AND g.z BETWEEN ?8 AND ?9)
       ORDER BY j.key`,
      // (what held the blocks was read before: with a removal near by in between nothing is put back, and putBack tries again)
      list, tag, now.toISOString(), now.getTime(), revision, Math.min(...xs) - 1, Math.max(...xs) + 1, Math.min(...zs) - 1, Math.max(...zs) + 1,
    ),
    // a guest may have become an account meanwhile, or the author may be gone: the block is then nobody's, as their other blocks are
    s.prepare(
      `UPDATE world_blocks SET (id, creator_id, created_at) = (SELECT d.block_id, COALESCE((SELECT COALESCE(o.merged_into, o.id) FROM owners o WHERE o.id = d.block_creator), (SELECT id FROM "user" WHERE id = d.block_creator)), COALESCE(d.block_created_at, world_blocks.created_at) FROM world_actions a
           JOIN world_actions d ON d.id = CAST(substr(a.request_id, length(?2) + 1) AS INTEGER) WHERE a.id = world_blocks.id)
       WHERE id IN (SELECT a.id FROM json_each(?1) j CROSS JOIN world_actions a INDEXED BY world_actions_request ON a.owner_id IS NULL AND a.request_id = ?2 || json_extract(j.value, '$[0]') || ':' || json_extract(j.value, '$[10]'))`,
      list, tag,
    ),
    s.prepare("SELECT request_id FROM world_actions WHERE owner_id IS NULL AND request_id IN (SELECT ?2 || json_extract(value, '$[0]') || ':' || json_extract(value, '$[10]') FROM json_each(?1))", list, tag),
  ]);
  const placed = new Set(done!.results.map((r) => parseInt(String(r.request_id).slice(tag.length), 10)));
  const back = fit.filter((h) => placed.has(n(h.id)));
  if (!back.length) return null;
  await bumpAround(s, back.map((h) => ({ x: n(h.x), y: n(h.y), z: n(h.z), type: String(h.type), rot: n(h.rot), delta: 1 as const })), now.toISOString());
  return back;
}

/** the holes other people left in a person's blocks; removals in an open building are the finishing of it, not damage, but still the author's to undo */
const lostHoles = (s: Store, author: string, nowMs: number, before = Number.MAX_SAFE_INTEGER): D1PreparedStatement =>
  s.prepare(`SELECT ${HOLE_COLUMNS} FROM world_actions d INDEXED BY world_actions_lost WHERE d.block_creator IN (SELECT ?1 UNION ALL SELECT guest_id FROM merges WHERE user_id = ?1 AND status = 'done')
    AND d.owner_id IS NOT ?1 AND d.id < ?4 AND d.created_ms > ?2 AND ${HOLE} ORDER BY d.id DESC LIMIT ?3`, author, nowMs - CARE.restoreDays * DAY, STEP, before);

export function careRoutes(app: Hono<AppEnv>, deps: Deps): void {
  const limited = async (c: Context<AppEnv>, owner: string): Promise<void> => {
    if (!(await hit(c.get("store"), LIMITS.worldLostPerOwner, owner, deps.now().getTime(), c.env.BETTER_AUTH_SECRET))) throw new ApiError(429, "RATE_LIMITED", "Too many requests. Try again later.");
  };

  // what other people removed of the signed-in person's own blocks and nothing has happened to since (nobody learns who it was)
  app.get("/api/v1/world/lost", async (c) => {
    const account = await accountOf(c);
    if (!account) return c.json({ count: 0 } satisfies WorldLost);
    await limited(c, account.id);
    const rows = (await lostHoles(c.get("store"), account.id, deps.now().getTime()).all<Row>()).results;
    const out: WorldLost = rows.length ? { count: rows.length, last: n(rows[0]!.id), x: n(rows[0]!.x), z: n(rows[0]!.z) } : { count: 0 };
    return c.json(out);
  });

  app.post("/api/v1/world/lost/restore", async (c) => {
    const account = await accountOf(c);
    if (!account) throw new ApiError(401, "SIGN_IN_REQUIRED", "Log in to put your blocks back");
    const body = await smallBody(c, WorldLostRestoreRequestSchema);
    await limited(c, account.id);
    const s = c.get("store");
    const now = deps.now();
    const [holes, stop] = await s.batch([
      lostHoles(s, account.id, now.getTime(), body.before),
      s.prepare("SELECT (SELECT mode FROM world_meta WHERE id = 1) AS mode, EXISTS (SELECT 1 FROM world_blocked WHERE owner_id = ?1) AS blocked, (SELECT deleting_at FROM owners WHERE id = ?1) AS deleting", account.id),
    ]);
    const gate = stop!.results[0];
    if (gate?.deleting) throw new ApiError(409, "ACCOUNT_DELETING", "This account is being deleted");
    if (n(gate?.blocked) === 1) throw new ApiError(403, "WORLD_BLOCKED", "Editing the world is stopped for this account");
    if (gate?.mode === "read_only") throw new ApiError(403, "WORLD_READ_ONLY", "The world is read-only for now");
    const back = await putBack(s, holes!.results, now, "author");
    // taking back what was removed from a building says the removal was unwanted; two such authors pause the remover (an administrator is never paused)
    const removers = [...new Set(back.filter((h) => n(h.solid) === 1 && h.owner_id != null).map((h) => String(h.owner_id)))];
    if (removers.length)
      await s
        .prepare(
          `INSERT INTO world_removal_marks(owner_id, author_id, created_ms) SELECT value, ?2, ?3 FROM json_each(?1) WHERE NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = value AND role = 'admin')
           ON CONFLICT(owner_id, author_id) DO UPDATE SET created_ms = excluded.created_ms`,
          JSON.stringify(removers), account.id, now.getTime(),
        )
        .run();
    const list = holes!.results;
    return c.json({ restored: back.length, left: list.length - back.length, ...(list.length === STEP ? { next: n(list[STEP - 1]!.id) } : {}) } satisfies WorldRestoreResult);
  });

  // ---------- administrators ----------

  /** how far from the chosen column the history of a place looks */
  const REACH = 12;
  const place = (x: number, z: number): string => `d.x IN (${span(x, REACH)}) AND d.z BETWEEN ${z - REACH} AND ${z + REACH}`;

  // who removed other people's blocks near a column, the newest first
  app.get("/api/v1/world/admin/removals", async (c) => {
    await administrator(c);
    const x = Number(c.req.query("x"));
    const z = Number(c.req.query("z"));
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(z) || Math.abs(x) > 1e6 || Math.abs(z) > 1e6) throw new ApiError(400, "VALIDATION_ERROR", "x and z are needed");
    const rows = (
      await c
        .get("store")
        .prepare(
          `SELECT g.*, u.name, COALESCE(w.built, 0) AS built, b.created_at AS since, (SELECT COUNT(*) FROM world_removal_marks m WHERE m.owner_id = g.owner_id AND m.created_ms > ?1) AS marks, EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = g.owner_id AND r.role = 'admin') AS admin FROM (
             SELECT d.owner_id, COUNT(*) AS removed, SUM(CASE WHEN ${HOLE} THEN 1 ELSE 0 END) AS holes, MIN(d.created_at) AS first, MAX(d.created_at) AS last, MAX(d.id) AS newest
             FROM world_actions d WHERE ${place(x, z)} AND d.foreign_destroy = 1
             GROUP BY d.owner_id) g
           LEFT JOIN "user" u ON u.id = g.owner_id LEFT JOIN world_wallet w ON w.owner_id = g.owner_id LEFT JOIN world_blocked b ON b.owner_id = g.owner_id
           ORDER BY g.newest DESC LIMIT 30`,
          marksSince(deps.now().getTime()),
        )
        .all<Row>()
    ).results;
    const people: WorldAdminRemover[] = rows.map((r) => ({
      id: r.owner_id == null ? null : String(r.owner_id),
      name: r.name == null ? "" : String(r.name),
      built: n(r.built),
      banned: r.since != null,
      paused: n(r.marks) >= CARE.complaints,
      ...(n(r.admin) === 1 ? { admin: true } : {}),
      removed: n(r.removed),
      holes: n(r.holes),
      first: String(r.first),
      last: String(r.last),
    }));
    return c.json({ people });
  });

  // puts back what one person removed of other people's blocks: everywhere, or (a deleted account has no id) round a column; steps of up to 100
  app.post("/api/v1/world/admin/restore", async (c) => {
    await administrator(c);
    const body = await smallBody(c, WorldPlaceRestoreRequestSchema);
    const s = c.get("store");
    const at = body.at ? ` AND ${place(body.at[0], body.at[1])}` : "";
    if (body.userId === null && !body.at) throw new ApiError(400, "VALIDATION_ERROR", "A person or a place is needed");
    const holes = (await s.prepare(`SELECT ${HOLE_COLUMNS} FROM world_actions d WHERE d.owner_id IS ?1 AND d.id < ?2${at} AND ${HOLE} ORDER BY d.id DESC LIMIT ?3`, body.userId, body.before ?? Number.MAX_SAFE_INTEGER, STEP).all<Row>()).results;
    const back = await putBack(s, holes, deps.now(), "admin");
    return c.json({ restored: back.length, left: holes.length - back.length, ...(holes.length === STEP ? { next: n(holes[holes.length - 1]!.id) } : {}) } satisfies WorldRestoreResult);
  });

  // a paused person may remove other people's blocks again
  app.post("/api/v1/world/admin/allow", async (c) => {
    await administrator(c);
    const body = await smallBody(c, WorldAllowRequestSchema);
    await c.get("store").prepare("DELETE FROM world_removal_marks WHERE owner_id = ?1", body.userId).run();
    return c.json({ ok: true });
  });
}

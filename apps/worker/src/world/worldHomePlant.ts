import type { Hono } from "hono";
import { WorldHomePlantSchema } from "@typeguru/contracts";
import { acceptedTypes, planHome, plaqueSupport, TREE_CLEAR_HEIGHT, type HomePlan, type HomeRecipe } from "@typeguru/core";
import { ApiError } from "../errors.js";
import { n, type Row } from "../routes/rows.js";
import type { Store } from "../store.js";
import type { AppEnv, Deps } from "../types.js";
import { actor, gate, limited } from "./worldEdits.js";
import { checkMayEdit, editReads, homeOf, homeRead, progressOf, stateOf, TERRAIN_IDS, terrainTypes, type HomeRow } from "./worldHomeState.js";
import { smallBody } from "./worldRequest.js";

/** Finishing a home by planting its tree. */

/** what must stand, as JSON for the UPDATE: `s` the sets of accepted types, `e` the cells [x, y, z, set] (set -1: any ground) */
function requiredCells(plan: HomePlan, ox: number, oz: number): string {
  const sets: string[][] = [];
  const setOf = new Map<string, number>();
  const cells: number[][] = [];
  for (const e of plan.elements) {
    if (!e.required) continue;
    const types = acceptedTypes(e);
    const key = types.join(",");
    let i = setOf.get(key);
    if (i === undefined) {
      i = sets.length;
      setOf.set(key, i);
      sets.push(types);
    }
    cells.push([e.x + ox, e.y, e.z + oz, i]);
  }
  for (const [x, z] of plan.land) cells.push([x + ox, 0, z + oz, -1]);
  return JSON.stringify({ s: sets, e: cells });
}

/** why the UPDATE changed nothing: read from the home as it is after it */
async function plantRefusal(s: Store, owner: string, body: { x: number; z: number; expectedRevision: number }, row: HomeRow, after: HomeRow | undefined, plan: HomePlan, adminFinish: boolean, nowMs: number): Promise<ApiError> {
  if (!after || after.revision !== body.expectedRevision) return new ApiError(409, "HOME_CHANGED", "The home changed since you looked: check it again", { revision: after?.revision });
  if ((!adminFinish && after.status !== "building") || after.expires_ms === null || after.expires_ms <= nowMs) return new ApiError(409, "HOME_NOT_ACTIVE", "This home's protection has lapsed");
  const { plaque } = plan;
  const progress = await progressOf(s, after, plan, owner);
  const left = progress.structure.total - progress.structure.done + (progress.land.total - progress.land.done);
  if (left > 0) return new ApiError(409, "STRUCTURE_INCOMPLETE", "The home is not finished yet", { left });
  if (plaque) {
    const taken = await s.prepare("SELECT type FROM world_blocks WHERE x = ?1 AND y = ?2 AND z = ?3 LIMIT 1", plaque.x + row.origin_x, plaque.y, plaque.z + row.origin_z).first<Row>();
    if (taken) return new ApiError(409, "TREE_BLOCKED", "The name plaque's place is taken: clear it first", { kind: "plaque", type: String(taken.type) });
  }
  const column = await s.prepare("SELECT y, type FROM world_blocks WHERE x = ?1 AND z = ?2 AND y BETWEEN 0 AND ?3 ORDER BY y LIMIT 8", body.x, body.z, TREE_CLEAR_HEIGHT).all<Row>();
  const ground = column.results.some((r) => n(r.y) === 0 && terrainTypes.has(String(r.type)));
  const above = column.results.find((r) => n(r.y) >= 1);
  if (!ground) return new ApiError(409, "TREE_BLOCKED", "The tree needs ground", { kind: "ground" });
  if (above) return new ApiError(409, "TREE_BLOCKED", "Something stands where the tree would grow", { kind: "obstruction", y: n(above.y), type: String(above.type) });
  return new ApiError(409, "HOME_CHANGED", "The home changed since you looked: check it again", { revision: after.revision });
}

export function plantRoute(app: Hono<AppEnv>, deps: Deps): void {
  // TG_013 stage 6: plant the personal tree. One UPDATE turns the plot into a completed home only if, in that same transaction, the revision
  // is the one the owner saw, the plot is unexpired, every required land cell and structure block stands (the owner's own, a compatible
  // type), and the tree's cell has ground and an empty column: no half-completed state, whatever is edited concurrently.
  app.post("/api/v1/world/home/plant", (c) =>
    limited(c, async () => {
      const body = await smallBody(c, WorldHomePlantSchema, 2048);
      const owner = await actor(c);
      await gate(c);
      const s = c.get("store");
      const nowMs = deps.now().getTime();
      const [meta, blocked, deleting, existing] = await s.batch(editReads(s, owner));
      const row = homeOf(existing);
      if (!row) throw new ApiError(409, "HOME_NOT_ACTIVE", "Start a home and build it first");
      if ((row.status === "pending" || body.expectedKey !== undefined) && row.home_key !== body.expectedKey)
        throw new ApiError(409, "HOME_CHANGED", "The selected home changed");
      // the same planting again (a retry, a second tab) answers with what it made
      if (row.status === "completed") {
        if (row.tree_request_id === body.requestId) return c.json(await stateOf(s, row, owner, nowMs));
        throw new ApiError(409, "HOME_COMPLETE", "This home already has its tree");
      }
      checkMayEdit(meta, blocked, deleting);
      const adminFinish = row.status === "pending" && !!(await s.prepare("SELECT 1 FROM user_roles WHERE user_id = ?1 AND role = 'admin'", owner).first());
      if ((!adminFinish && row.status !== "building") || row.expires_ms === null || row.expires_ms <= nowMs) throw new ApiError(409, "HOME_NOT_ACTIVE", "This home's protection has lapsed or not started");
      if (row.revision !== body.expectedRevision) throw new ApiError(409, "HOME_CHANGED", "The home changed since you looked: check it again", { revision: row.revision });
      let plan: HomePlan;
      try {
        plan = planHome(JSON.parse(row.recipe_json) as HomeRecipe);
      } catch {
        throw new ApiError(422, "HOME_RECIPE_INVALID", "This home design can no longer be built by this version");
      }
      const ox = row.origin_x;
      const oz = row.origin_z;
      if (!plan.treeCells.some(([x, z]) => x + ox === body.x && z + oz === body.z)) throw new ApiError(422, "TREE_POSITION", "The tree must stand in a marked cell of the yard");

      const req = requiredCells(plan, ox, oz);
      const support = plan.plaque ? plaqueSupport(plan.plaque) : null;
      const plaque = plan.plaque;
      const results = await s.batch([
        s.prepare(
          `UPDATE world_homes SET status = 'completed', expires_ms = NULL, completed_ms = ?3, last_progress_ms = ?3, revision = revision + 1,
             tree_species = ?4, tree_x = ?5, tree_z = ?6, tree_request_id = ?7,
             tree_chars_hw = (SELECT COALESCE(SUM(chars_total), 0) FROM owner_state WHERE owner_id = ?2),
             plaque_x = ?10, plaque_y = ?11, plaque_z = ?12, plaque_rot = ?13, plaque_wx = ?14, plaque_wz = ?15
           WHERE id = ?1 AND owner_id = ?2 AND home_key = ?18 AND expires_ms > ?3 AND revision = ?8
             AND (status = 'building' OR (status = 'pending'
               AND EXISTS (SELECT 1 FROM user_roles WHERE user_id = ?2 AND role = 'admin')
               AND NOT EXISTS (
                 SELECT 1 FROM world_home_chunks mine JOIN world_home_chunks other ON mine.cx = other.cx AND mine.cz = other.cz
                 JOIN world_homes h ON other.home_id = h.id
                 WHERE mine.home_id = ?1 AND h.id <> ?1 AND h.status IN ('building', 'completed')
                   AND (h.expires_ms IS NULL OR h.expires_ms > ?3)
                   AND h.min_x <= world_homes.max_x AND h.max_x >= world_homes.min_x
                   AND h.min_z <= world_homes.max_z AND h.max_z >= world_homes.min_z)
               AND NOT EXISTS (
                 SELECT 1 FROM world_blocks f WHERE f.x BETWEEN world_homes.min_x AND world_homes.max_x
                   AND f.z BETWEEN world_homes.min_z AND world_homes.max_z AND f.creator_id IS NOT ?2
                   AND (f.y > 0 OR f.type NOT IN (SELECT value FROM json_each(?17))))
               AND NOT EXISTS (SELECT 1 FROM world_tower t WHERE t.status = 'active'
                 AND t.x0 - 1 <= world_homes.max_x AND t.x1 + 1 >= world_homes.min_x
                 AND t.z0 - 1 <= world_homes.max_z AND t.z1 + 1 >= world_homes.min_z)))

             AND NOT EXISTS (SELECT 1 FROM world_blocked WHERE owner_id = ?2) AND (SELECT mode FROM world_meta WHERE id = 1) <> 'read_only'
             AND EXISTS (SELECT 1 FROM world_blocks WHERE x = ?5 AND z = ?6 AND y = 0 AND type IN (SELECT value FROM json_each(?17)))
             AND (?10 IS NULL OR NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = ?10 AND y = ?11 AND z = ?12))
             AND (?14 IS NULL OR EXISTS (SELECT 1 FROM world_blocks WHERE x = ?14 AND y = ?11 AND z = ?15))
             AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = ?5 AND z = ?6 AND y BETWEEN 1 AND ?16)
             AND (SELECT COUNT(*) FROM json_each(?9, '$.e') j WHERE EXISTS (
                   SELECT 1 FROM world_blocks b
                   WHERE b.x = json_extract(j.value, '$[0]') AND b.y = json_extract(j.value, '$[1]') AND b.z = json_extract(j.value, '$[2]')
                     AND ((json_extract(j.value, '$[3]') < 0 AND b.type IN (SELECT value FROM json_each(?17))) OR (b.creator_id = ?2 AND b.type IN (SELECT value FROM json_each(?9, '$.s[' || json_extract(j.value, '$[3]') || ']')))))
                 ) = json_array_length(?9, '$.e')`,
          row.id, owner, nowMs, body.species, body.x, body.z, body.requestId, body.expectedRevision, req,
          plaque ? plaque.x + ox : null, plaque ? plaque.y : null, plaque ? plaque.z + oz : null, plaque ? plaque.rot : null,
          support ? support.x + ox : null, support ? support.z + oz : null, TREE_CLEAR_HEIGHT, TERRAIN_IDS, row.home_key,
        ),
        homeRead(s, owner),
      ]);
      const after = results[1]!.results[0] as unknown as HomeRow | undefined;
      if (after?.status === "completed" && after.tree_request_id === body.requestId) return c.json(await stateOf(s, after, owner, nowMs), 201);
      if (after?.status === "completed") throw new ApiError(409, "HOME_COMPLETE", "This home already has its tree");

      // refused: say why (a second read, only on this path)
      throw await plantRefusal(s, owner, body, row, after, plan, adminFinish, nowMs);
    }),
  );
}

import type { Hono } from "hono";
import { WorldHomeStartSchema } from "@typeguru/contracts";
import { chunkOf, HOME_RECIPE_VERSION, HOME_TUNING, planHome, plotOf, recipeProblem, touchesShared, WORLD, type HomePlan, type HomeRecipe } from "@typeguru/core";
import { SHARED_SQL, sharedFrom } from "../community.js";
import { ApiError } from "../errors.js";
import { n, type Row } from "../routes/rows.js";
import type { AppEnv, Deps } from "../types.js";
import { actor, gate, limited } from "./worldEdits.js";
import { checkMayEdit, editReads, homeOf, homeRead, ownRow, stateOf, TERRAIN_IDS, type HomeRow } from "./worldHomeState.js";
import { smallBody } from "./worldRequest.js";

/** Choosing the place of a home: the plan rebuilt from its recipe, the plot checked against the world, one pending row per account. */

const conflict = (kind: string, text: string, details: Row = {}): ApiError => new ApiError(409, "PLOT_CONFLICT", text, { kind, ...details });

export function startRoute(app: Hono<AppEnv>, deps: Deps): void {
  app.post("/api/v1/world/home/start", (c) =>
    limited(c, async () => {
      const body = await smallBody(c, WorldHomeStartSchema, 4096);
      const owner = await actor(c);
      await gate(c);
      const s = c.get("store");
      const nowMs = deps.now().getTime();
      const recipe = body.recipe as HomeRecipe;
      let plan: HomePlan;
      try {
        if (recipe.v !== HOME_RECIPE_VERSION || recipeProblem(recipe)) throw new Error("recipe");
        plan = planHome(recipe);
      } catch {
        throw new ApiError(422, "HOME_RECIPE_INVALID", "This home design cannot be built");
      }
      const { plot, core } = plotOf(plan, body.x, body.z);
      if (Math.max(Math.abs(plot[0]), Math.abs(plot[1]), Math.abs(plot[2]), Math.abs(plot[3])) > WORLD.maxXZ - 64) throw new ApiError(422, "HOME_OUT_OF_WORLD", "This place is outside the world");
      const [px0, pz0, px1, pz1] = plot;
      const cr = { cx0: chunkOf(px0), cx1: chunkOf(px1), cz0: chunkOf(pz0), cz1: chunkOf(pz1) };
      // every check in one round trip
      const [meta, blocked, deleting, existing, overlap, reserved, builds, structures, offTerrain, shore, towerRow, ideaRows] = await s.batch([
        ...editReads(s, owner),
        s.prepare(
          `SELECT h.home_key, h.min_x, h.min_z, h.max_x, h.max_z FROM world_home_chunks c JOIN world_homes h ON h.id = c.home_id
           WHERE c.cx BETWEEN ?1 AND ?2 AND c.cz BETWEEN ?3 AND ?4 AND h.owner_id <> ?5 AND h.status IN ('building', 'completed') AND (h.expires_ms IS NULL OR h.expires_ms > ?6)
             AND h.min_x <= ?8 AND h.max_x >= ?7 AND h.min_z <= ?10 AND h.max_z >= ?9 LIMIT 1`,
          cr.cx0, cr.cx1, cr.cz0, cr.cz1, owner, nowMs, px0, px1, pz0, pz1,
        ),
        s.prepare("SELECT x, z, slug FROM community_reserved WHERE x BETWEEN ?1 AND ?2 AND z BETWEEN ?3 AND ?4 LIMIT 1", px0, px1, pz0, pz1),
        s.prepare(SHARED_SQL[0]),
        // anything standing above the ground that is not this account's own, at any height, in the whole plot
        s.prepare(
          `SELECT x, y, z, type FROM world_blocks WHERE cx BETWEEN ?1 AND ?2 AND cz BETWEEN ?3 AND ?4 AND x BETWEEN ?5 AND ?6 AND z BETWEEN ?7 AND ?8 AND y >= 1 AND (creator_id IS NULL OR creator_id <> ?9) LIMIT 1`,
          cr.cx0, cr.cx1, cr.cz0, cr.cz1, px0, px1, pz0, pz1, owner,
        ),
        // sea-level pieces that are not bare ground (bridges, boats, buoys) of somebody else
        s.prepare(
          `SELECT x, y, z, type FROM world_blocks WHERE cx BETWEEN ?1 AND ?2 AND cz BETWEEN ?3 AND ?4 AND x BETWEEN ?5 AND ?6 AND z BETWEEN ?7 AND ?8 AND y = 0 AND (creator_id IS NULL OR creator_id <> ?9) AND type NOT IN (SELECT value FROM json_each(?10)) LIMIT 1`,
          cr.cx0, cr.cx1, cr.cz0, cr.cz1, px0, px1, pz0, pz1, owner, TERRAIN_IDS,
        ),
        // Check only the required footprint. The yard can extend over water.
        s.prepare(
          `SELECT 1 AS missing FROM json_each(?1) cell
           WHERE NOT EXISTS (SELECT 1 FROM world_blocks b
             WHERE b.x = ?2 + json_extract(cell.value, '$[0]') AND b.z = ?3 + json_extract(cell.value, '$[1]')
               AND b.y = 0 AND b.type IN (SELECT value FROM json_each(?4))) LIMIT 1`,
          JSON.stringify(plan.land), body.x, body.z, TERRAIN_IDS,
        ),
        // the statistics tower's footprint and its one-cell ring are kept clear
        s.prepare("SELECT 1 AS t FROM world_tower WHERE id = 1 AND status = 'active' AND x0 - 1 <= ?2 AND x1 + 1 >= ?1 AND z0 - 1 <= ?4 AND z1 + 1 >= ?3", px0, px1, pz0, pz1),
        s.prepare(SHARED_SQL[1]),
      ]);
      checkMayEdit(meta, blocked, deleting);

      const row = homeOf(existing);
      // the same start again (a retry, a second tab) is answered with what it made
      if (row && row.start_request_id === body.requestId) return c.json(await stateOf(s, row, owner, nowMs));
      if (row?.status === "completed") throw new ApiError(409, "HOME_EXISTS", "This account already has a home");
      if (row?.status === "building" && row.expires_ms !== null && row.expires_ms > nowMs) throw new ApiError(409, "HOME_ACTIVE", "This account is already building a home");

      const other = overlap!.results[0];
      if (other) throw conflict("plot", "Another home is protected here", { plot: [n(other.min_x), n(other.min_z), n(other.max_x), n(other.max_z)] });
      if (reserved!.results[0] || towerRow!.results[0]) throw conflict("monument", "This place is kept for a shared monument");
      // D237: no home on what the shared buildings keep, the row round their walls included (it would be locked for its owner)
      if (touchesShared(sharedFrom(builds!.results, ideaRows!.results), { x0: px0, z0: pz0, x1: px1, z1: pz1 })) throw conflict("monument", "This place is kept for a shared building");
      const structure = structures!.results[0];
      if (structure) throw conflict("structure", "Somebody else's building stands in this plot", { x: n(structure.x), y: n(structure.y), z: n(structure.z), type: String(structure.type) });
      const piece = offTerrain!.results[0];
      if (piece) throw conflict("structure", "Somebody else's building stands in this plot", { x: n(piece.x), y: n(piece.y), z: n(piece.z), type: String(piece.type) });
      if (shore!.results.length) throw conflict("ocean", "Extend the shore under the full footprint first");

      const key = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
      const ttl = HOME_TUNING.inactivityDays * 86_400_000;
      const statements = [
        // an expired or unclaimed earlier choice goes (its chunk rows with it); built blocks stay
        ...(row
          ? [
              s.prepare("DELETE FROM world_home_chunks WHERE home_id = ?1 AND EXISTS (SELECT 1 FROM world_homes WHERE id = ?1 AND (status = 'pending' OR expires_ms <= ?2))", row.id, nowMs),
              s.prepare("DELETE FROM world_homes WHERE id = ?1 AND (status = 'pending' OR expires_ms <= ?2)", row.id, nowMs),
            ]
          : []),
        s.prepare(
          `INSERT INTO world_homes(home_key, owner_id, start_request_id, recipe_version, recipe_json, origin_x, origin_z, min_x, max_x, min_z, max_z,
             core_min_x, core_max_x, core_min_z, core_max_z, cx0, cx1, cz0, cz1, status, ttl_ms, created_ms, last_progress_ms, expires_ms)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, 'pending', ?20, ?21, ?21, ?22)`,
          key, owner, body.requestId, HOME_RECIPE_VERSION, JSON.stringify(recipe), body.x, body.z, px0, px1, pz0, pz1, core[0], core[2], core[1], core[3], cr.cx0, cr.cx1, cr.cz0, cr.cz1, ttl, nowMs, nowMs + HOME_TUNING.pendingMinutes * 60_000,
        ),
      ];
      for (let cx = cr.cx0; cx <= cr.cx1; cx++) for (let cz = cr.cz0; cz <= cr.cz1; cz++) statements.push(s.prepare("INSERT INTO world_home_chunks(cx, cz, home_id) SELECT ?1, ?2, id FROM world_homes WHERE owner_id = ?3", cx, cz, owner));
      statements.push(homeRead(s, owner));
      try {
        const results = await s.batch(statements);
        return c.json(await stateOf(s, results[results.length - 1]!.results[0] as unknown as HomeRow, owner, nowMs), 201);
      } catch (e) {
        // a parallel start of this account committed first (UNIQUE owner): its outcome, or "already building"
        const again = await ownRow(s, owner);
        if (again && again.start_request_id === body.requestId) return c.json(await stateOf(s, again, owner, nowMs));
        if (again && /UNIQUE/i.test(String(e))) throw new ApiError(409, "HOME_ACTIVE", "This account is already building a home");
        throw e;
      }
    }),
  );
}
